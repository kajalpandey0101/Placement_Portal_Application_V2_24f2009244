import re

from flask import Blueprint, g, jsonify, request
from flask_jwt_extended import create_access_token, get_jwt
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash

from backend.cache import invalidate_admin_cache, set_value
from backend.models import CompanyProfile, StudentProfile, User, db
from backend.routes import company_approval_error, parse_float, parse_int, role_required


auth_bp = Blueprint("auth", __name__)
EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def _credentials(data):
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    full_name = str(data.get("full_name", "")).strip()
    if not EMAIL_PATTERN.match(email):
        raise ValueError("A valid email is required")
    if len(password) < 8:
        raise ValueError("Password must be at least 8 characters")
    if not full_name:
        raise ValueError("full_name is required")
    return email, password, full_name


@auth_bp.post("/register/student")
def register_student():
    data = request.get_json(silent=True) or {}
    try:
        email, password, full_name = _credentials(data)
        roll_number = str(data.get("roll_number", "")).strip()
        branch = str(data.get("branch", "")).strip()
        if not roll_number:
            raise ValueError("roll_number is required")
        if not branch:
            raise ValueError("branch is required")
        cgpa = parse_float(data.get("cgpa"), "cgpa", 0, 10)
        graduation_year = parse_int(data.get("graduation_year"), "graduation_year", 2000)
    except ValueError as exc:
        return jsonify(error=str(exc)), 400

    if User.query.filter_by(email=email).first() or StudentProfile.query.filter_by(
        roll_number=roll_number
    ).first():
        return jsonify(error="Email or roll number is already registered"), 409

    user = User(
        email=email,
        password=generate_password_hash(password),
        full_name=full_name,
        role="student",
    )
    user.student_profile = StudentProfile(
        roll_number=roll_number,
        branch=branch,
        cgpa=cgpa,
        graduation_year=graduation_year,
        phone=str(data.get("phone", "")).strip() or None,
    )
    db.session.add(user)
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return jsonify(error="Email or roll number is already registered"), 409
    invalidate_admin_cache()
    return jsonify(message="Student registered", user=user.to_dict()), 201


@auth_bp.post("/register/company")
def register_company():
    data = request.get_json(silent=True) or {}
    try:
        email, password, full_name = _credentials(data)
        company_name = str(data.get("company_name", "")).strip()
        hr_contact_name = str(data.get("hr_contact_name", "")).strip()
        if not company_name:
            raise ValueError("company_name is required")
        if not hr_contact_name:
            raise ValueError("hr_contact_name is required")
    except ValueError as exc:
        return jsonify(error=str(exc)), 400

    if User.query.filter_by(email=email).first():
        return jsonify(error="Email is already registered"), 409

    user = User(
        email=email,
        password=generate_password_hash(password),
        full_name=full_name,
        role="company",
    )
    user.company_profile = CompanyProfile(
        company_name=company_name,
        hr_contact_name=hr_contact_name,
        hr_phone=str(data.get("hr_phone", "")).strip() or None,
        website=str(data.get("website", "")).strip() or None,
        industry=str(data.get("industry", "")).strip() or None,
        description=str(data.get("description", "")).strip() or None,
        approval_status="pending",
    )
    db.session.add(user)
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return jsonify(error="Email is already registered"), 409
    invalidate_admin_cache()
    return jsonify(
        message=(
            "Company registered successfully. Your account is pending admin approval. "
            "You will be able to login once the admin approves your registration."
        ),
        user=user.to_dict(),
    ), 201


@auth_bp.post("/login")
def login():
    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    if not email or not password:
        return jsonify(error="Email and password are required"), 400
    user = User.query.filter_by(email=email).first()
    if user is None or not check_password_hash(user.password, password):
        return jsonify(error="Invalid email or password"), 401
    if not user.is_active or user.is_blacklisted:
        return jsonify(error="Account is inactive or blacklisted"), 403
    approval_error = company_approval_error(user)
    if approval_error:
        return jsonify(error=approval_error), 403
    token = create_access_token(identity=str(user.id), additional_claims={"role": user.role})
    return jsonify(access_token=token, user=user.to_dict()), 200


@auth_bp.post("/logout")
@role_required("admin", "company", "student")
def logout():
    token = get_jwt()
    ttl = max(int(token["exp"] - token["iat"]), 1)
    if not set_value(f"jwt:revoked:{token['jti']}", "1", ttl):
        return jsonify(error="Logout service is temporarily unavailable"), 503
    return jsonify(message="Logged out"), 200


@auth_bp.get("/me")
@role_required("admin", "company", "student")
def me():
    user = g.current_user
    result = user.to_dict()
    if user.role == "student":
        result["profile"] = user.student_profile.to_dict(include_user=False)
    elif user.role == "company":
        result["profile"] = user.company_profile.to_dict(include_user=False)
    return jsonify(user=result), 200
