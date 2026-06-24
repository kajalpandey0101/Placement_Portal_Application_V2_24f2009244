import json
import math
import re
from datetime import date, datetime
from functools import wraps

from flask import g, jsonify
from flask_jwt_extended import get_jwt_identity, verify_jwt_in_request

from backend.cache import invalidate_drive_cache
from backend.models import PlacementDrive, User, db


EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def company_approval_error(user):
    """Return the login/access error for a company that has not been approved."""
    if user.role != "company":
        return None
    company = user.company_profile
    status = (company.approval_status if company else None) or "pending"
    if status == "approved":
        return None
    if status == "rejected":
        return "Your company registration has been rejected by the admin."
    return (
        "Your company account is pending admin approval. "
        "Please wait for the admin to approve your registration before logging in."
    )


def role_required(*roles):
    """Authorize from the current database row, not from stale JWT role claims."""

    def decorator(view):
        @wraps(view)
        def wrapped(*args, **kwargs):
            verify_jwt_in_request()
            try:
                user_id = int(get_jwt_identity())
            except (TypeError, ValueError):
                return jsonify(error="Invalid token identity"), 401
            user = db.session.get(User, user_id)
            if user is None:
                return jsonify(error="User no longer exists"), 401
            if not user.is_active or user.is_blacklisted:
                return jsonify(error="Account is inactive or blacklisted"), 403
            if roles and user.role not in roles:
                return jsonify(error="You do not have permission for this action"), 403
            approval_error = company_approval_error(user)
            if approval_error:
                return jsonify(error=approval_error), 403
            g.current_user = user
            return view(*args, **kwargs)

        return wrapped

    return decorator


def parse_date(value, field, required=True):
    if value in (None, ""):
        if required:
            raise ValueError(f"{field} is required")
        return None
    try:
        return date.fromisoformat(str(value))
    except ValueError as exc:
        raise ValueError(f"{field} must use YYYY-MM-DD format") from exc


def parse_datetime(value, field="interview_datetime"):
    if value in (None, ""):
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return parsed.replace(tzinfo=None) if parsed.tzinfo else parsed
    except ValueError as exc:
        raise ValueError(f"{field} must be a valid ISO-8601 datetime") from exc


def parse_float(value, field, minimum=None, maximum=None):
    try:
        result = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{field} must be a number") from exc
    if not math.isfinite(result):
        raise ValueError(f"{field} must be a finite number")
    if minimum is not None and result < minimum:
        raise ValueError(f"{field} must be at least {minimum}")
    if maximum is not None and result > maximum:
        raise ValueError(f"{field} must be at most {maximum}")
    return result


def normalize_email(value):
    email = str(value).strip().lower()
    if not EMAIL_PATTERN.match(email):
        raise ValueError("A valid email is required")
    return email


def parse_int(value, field, minimum=None):
    try:
        result = int(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{field} must be an integer") from exc
    if minimum is not None and result < minimum:
        raise ValueError(f"{field} must be at least {minimum}")
    return result


def normalize_branches(value):
    if isinstance(value, str):
        text = value.strip()
        if text.startswith("["):
            try:
                value = json.loads(text)
            except json.JSONDecodeError as exc:
                raise ValueError("eligible_branches must be a list or comma-separated string") from exc
        else:
            value = text.split(",")
    if not isinstance(value, list):
        raise ValueError("eligible_branches must be a list or comma-separated string")
    branches = []
    seen = set()
    for item in value:
        branch = str(item).strip()
        if branch and branch.casefold() not in seen:
            branches.append(branch)
            seen.add(branch.casefold())
    if not branches:
        raise ValueError("eligible_branches must contain at least one branch")
    return ",".join(branches)


def eligibility_error(student, drive, require_approved=True):
    if require_approved and drive.status != "approved":
        return "Drive is not open for applications"
    if date.today() > drive.application_deadline:
        return "Application deadline has passed"
    if student.cgpa < drive.min_cgpa:
        return f"CGPA must be at least {drive.min_cgpa:g}"
    eligible = {branch.casefold() for branch in drive.branch_list()}
    if student.branch.casefold() not in eligible:
        return f"Branch {student.branch} is not eligible"
    if student.graduation_year != drive.eligible_year:
        return f"Graduation year must be {drive.eligible_year}"
    return None


def close_expired_drives():
    drives = PlacementDrive.query.filter(
        PlacementDrive.status == "approved",
        PlacementDrive.application_deadline < date.today(),
    ).all()
    if not drives:
        return 0
    for drive in drives:
        drive.status = "closed"
    db.session.commit()
    invalidate_drive_cache()
    return len(drives)
