from datetime import date
from pathlib import Path

from flask import Blueprint, current_app, g, jsonify, request, send_file
from werkzeug.utils import secure_filename

from backend.cache import get_value, invalidate_admin_cache, invalidate_drive_cache, invalidate_student_applications, set_value
from backend.celery_worker import celery
from backend.models import Application, Notification, PlacementDrive, User, db
from backend.routes import (
    close_expired_drives,
    normalize_branches,
    normalize_email,
    parse_date,
    parse_datetime,
    parse_float,
    parse_int,
    role_required,
)


company_bp = Blueprint("company", __name__)


def _owned_drive(drive_id):
    return PlacementDrive.query.filter_by(
        id=drive_id, company_id=g.current_user.company_profile.id
    ).first()


def _drive_values(data, partial=False):
    required = (
        "job_title",
        "job_description",
        "location",
        "package_lpa",
        "min_cgpa",
        "eligible_branches",
        "eligible_year",
        "application_deadline",
    )
    if not partial:
        missing = [field for field in required if data.get(field) in (None, "", [])]
        if missing:
            raise ValueError(f"Missing required fields: {', '.join(missing)}")

    values = {}
    for field in ("job_title", "job_description", "location"):
        if field in data:
            value = str(data[field]).strip()
            if not value:
                raise ValueError(f"{field} cannot be empty")
            values[field] = value
    if "package_lpa" in data:
        values["package_lpa"] = parse_float(data["package_lpa"], "package_lpa", 0)
    if "min_cgpa" in data:
        values["min_cgpa"] = parse_float(data["min_cgpa"], "min_cgpa", 0, 10)
    if "eligible_branches" in data:
        values["eligible_branches"] = normalize_branches(data["eligible_branches"])
    if "eligible_year" in data:
        values["eligible_year"] = parse_int(data["eligible_year"], "eligible_year", 2000)
    if "application_deadline" in data:
        deadline = parse_date(data["application_deadline"], "application_deadline")
        if deadline < date.today():
            raise ValueError("application_deadline cannot be in the past")
        values["application_deadline"] = deadline
    if "drive_date" in data:
        values["drive_date"] = parse_date(data["drive_date"], "drive_date", required=False)
    return values


@company_bp.get("/dashboard")
@role_required("company")
def dashboard():
    close_expired_drives()
    company = g.current_user.company_profile
    drives = PlacementDrive.query.filter_by(company_id=company.id).order_by(
        PlacementDrive.created_at.desc()
    ).all()
    drive_ids = [drive.id for drive in drives]
    applications = (
        Application.query.filter(Application.drive_id.in_(drive_ids)).all() if drive_ids else []
    )
    return jsonify(
        approval_status=company.approval_status,
        drives=[drive.to_dict() for drive in drives],
        counts={
            "drives": len(drives),
            "applications": len(applications),
            "shortlisted": sum(app.status == "shortlisted" for app in applications),
            "selections": sum(app.status == "selected" for app in applications),
            "pending_drives": sum(drive.status == "pending" for drive in drives),
        },
    ), 200


@company_bp.route("/profile", methods=["GET", "PUT"])
@role_required("company")
def profile():
    company = g.current_user.company_profile
    if request.method == "GET":
        return jsonify(company=company.to_dict()), 200

    data = request.get_json(silent=True) or {}
    if "full_name" in data:
        full_name = str(data["full_name"]).strip()
        if not full_name:
            return jsonify(error="full_name cannot be empty"), 400
        g.current_user.full_name = full_name
    if "email" in data:
        try:
            email = normalize_email(data["email"])
        except ValueError as exc:
            return jsonify(error=str(exc)), 400
        duplicate = User.query.filter(User.email == email, User.id != g.current_user.id).first()
        if duplicate:
            return jsonify(error="Email is already registered"), 409
        g.current_user.email = email
    for field in (
        "company_name",
        "hr_contact_name",
        "hr_phone",
        "website",
        "industry",
        "description",
    ):
        if field in data:
            value = str(data[field]).strip()
            if field in {"company_name", "hr_contact_name"} and not value:
                return jsonify(error=f"{field} cannot be empty"), 400
            setattr(company, field, value or None)
    db.session.commit()
    invalidate_drive_cache()
    return jsonify(message="Profile updated", company=company.to_dict()), 200


@company_bp.post("/drives")
@role_required("company")
def create_drive():
    company = g.current_user.company_profile
    if company.approval_status != "approved":
        return jsonify(error="Company must be approved before creating a drive"), 403
    data = request.get_json(silent=True) or {}
    try:
        values = _drive_values(data)
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    drive = PlacementDrive(company_id=company.id, status="pending", **values)
    db.session.add(drive)
    db.session.commit()
    invalidate_drive_cache()
    return jsonify(message="Drive submitted for approval", drive=drive.to_dict()), 201


@company_bp.route("/drives/<int:drive_id>", methods=["GET", "PUT", "DELETE"])
@role_required("company")
def drive_detail(drive_id):
    drive = _owned_drive(drive_id)
    if drive is None:
        return jsonify(error="Drive not found"), 404
    if request.method == "GET":
        return jsonify(drive=drive.to_dict()), 200
    if request.method == "DELETE":
        if drive.applications:
            return jsonify(error="A drive with application history cannot be deleted"), 409
        db.session.delete(drive)
        db.session.commit()
        invalidate_drive_cache()
        return jsonify(message="Drive deleted"), 200

    if drive.status == "closed":
        return jsonify(error="A closed drive cannot be edited"), 400
    data = request.get_json(silent=True) or {}
    try:
        values = _drive_values(data, partial=True)
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    if not values:
        return jsonify(error="No editable drive fields supplied"), 400
    for field, value in values.items():
        setattr(drive, field, value)
    drive.status = "pending"
    db.session.commit()
    invalidate_drive_cache()
    return jsonify(message="Drive updated and resubmitted", drive=drive.to_dict()), 200


@company_bp.get("/drives/<int:drive_id>/applications")
@role_required("company")
def drive_applications(drive_id):
    drive = _owned_drive(drive_id)
    if drive is None:
        return jsonify(error="Drive not found"), 404
    records = Application.query.filter_by(drive_id=drive.id).order_by(
        Application.application_date.desc()
    ).all()
    return jsonify(
        applications=[app.to_dict(include_student=True, include_drive=False) for app in records]
    ), 200


@company_bp.get("/applications/<int:application_id>/resume")
@role_required("company")
def applicant_resume(application_id):
    application = db.session.get(Application, application_id)
    if (
        application is None
        or application.drive.company_id != g.current_user.company_profile.id
    ):
        return jsonify(error="Application not found"), 404
    resume_path = application.student.resume_path
    if not resume_path:
        return jsonify(error="This student has not uploaded a resume"), 404
    file_path = None
    for root in (
        Path(current_app.config["INSTANCE_PATH"]).resolve(),
        Path(current_app.config["UPLOAD_FOLDER"]).resolve(),
    ):
        candidate = (root / resume_path).resolve()
        if root in candidate.parents and candidate.is_file():
            file_path = candidate
            break
    if file_path is None:
        return jsonify(error="Resume file is no longer available"), 404
    return send_file(file_path, as_attachment=False, download_name=file_path.name)


@company_bp.post("/export")
@role_required("company")
def start_applicant_export():
    from backend.tasks import export_company_applicants

    try:
        task = export_company_applicants.delay(g.current_user.company_profile.id)
    except Exception:
        current_app.logger.exception("Could not enqueue company applicant export")
        return jsonify(error="Export service is temporarily unavailable"), 503
    if not set_value(
        f"export:company-owner:{task.id}",
        str(g.current_user.id),
        current_app.config["EXPORT_TTL"],
    ):
        task.revoke()
        return jsonify(error="Export service is temporarily unavailable"), 503
    return jsonify(task_id=task.id, status="PENDING"), 202


@company_bp.get("/export/<task_id>")
@role_required("company")
def applicant_export_status(task_id):
    if get_value(f"export:company-owner:{task_id}") != str(g.current_user.id):
        return jsonify(error="Export task not found"), 404
    result = celery.AsyncResult(task_id)
    if result.successful():
        payload = result.result if isinstance(result.result, dict) else {}
        filename = secure_filename(str(payload.get("filename", "")))
        export_folder = Path(current_app.config["EXPORT_FOLDER"]).resolve()
        export_path = (export_folder / filename).resolve()
        if not filename or export_folder not in export_path.parents or not export_path.is_file():
            return jsonify(error="Export file is no longer available"), 404
        if request.args.get("download", "").lower() in {"1", "true", "yes"}:
            return send_file(export_path, as_attachment=True, download_name=filename)
        return jsonify(
            task_id=task_id,
            status="SUCCESS",
            download_url=f"/api/company/export/{task_id}?download=1",
        ), 200
    if result.failed():
        return jsonify(task_id=task_id, status="FAILURE", error="Export failed"), 200
    return jsonify(task_id=task_id, status=result.state), 200


@company_bp.put("/applications/<int:application_id>/status")
@role_required("company")
def update_application_status(application_id):
    application = db.session.get(Application, application_id)
    if (
        application is None
        or application.drive.company_id != g.current_user.company_profile.id
    ):
        return jsonify(error="Application not found"), 404
    data = request.get_json(silent=True) or {}
    new_status = str(data.get("status", "")).strip()
    transitions = {
        "applied": {"shortlisted", "rejected"},
        "shortlisted": {"selected", "rejected"},
        "selected": set(),
        "rejected": set(),
    }
    if new_status not in {"shortlisted", "selected", "rejected"}:
        return jsonify(error="status must be shortlisted, selected, or rejected"), 400
    if new_status != application.status and new_status not in transitions[application.status]:
        return jsonify(error=f"Cannot change {application.status} to {new_status}"), 400
    try:
        if "interview_datetime" in data:
            application.interview_datetime = parse_datetime(data["interview_datetime"])
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    if "remarks" in data:
        application.remarks = str(data["remarks"]).strip() or None
    application.status = new_status
    if new_status == "selected":
        application.student.placement_status = "placed"
    details = [f"Your application for {application.drive.job_title} is now {new_status}."]
    if application.interview_datetime:
        details.append(
            f"Interview: {application.interview_datetime.strftime('%d %b %Y, %I:%M %p')}."
        )
    if application.remarks:
        details.append(f"Recruiter note: {application.remarks}")
    db.session.add(
        Notification(
            student_id=application.student_id,
            application_id=application.id,
            title=f"Application updated by {application.drive.company.company_name}",
            message=" ".join(details),
        )
    )
    db.session.commit()
    invalidate_student_applications(application.student_id)
    invalidate_admin_cache()
    return jsonify(
        message="Application status updated",
        application=application.to_dict(include_student=True),
    ), 200
