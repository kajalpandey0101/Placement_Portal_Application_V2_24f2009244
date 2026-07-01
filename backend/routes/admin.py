from datetime import date

from flask import Blueprint, jsonify, request
from sqlalchemy import func, or_

from backend.cache import (
    get_json,
    invalidate_admin_cache,
    invalidate_drive_cache,
    set_json,
)
from backend.models import Application, CompanyProfile, PlacementDrive, StudentProfile, User, db
from backend.routes import close_expired_drives, role_required


admin_bp = Blueprint("admin", __name__)


@admin_bp.get("/dashboard")
@role_required("admin")
def dashboard():
    close_expired_drives()
    cached = get_json("admin:dashboard")
    if cached is not None:
        return jsonify(cached), 200
    data = {
        "students": StudentProfile.query.count(),
        "companies": CompanyProfile.query.count(),
        "drives": PlacementDrive.query.count(),
        "applications": Application.query.count(),
        "selections": Application.query.filter_by(status="selected").count(),
    }
    set_json("admin:dashboard", data)
    return jsonify(data), 200


@admin_bp.get("/companies")
@role_required("admin")
def companies():
    query = CompanyProfile.query.join(User)
    status = request.args.get("status", "").strip()
    search = request.args.get("q", "").strip()
    if status:
        if status not in {"pending", "approved", "rejected"}:
            return jsonify(error="Invalid company status"), 400
        query = query.filter(CompanyProfile.approval_status == status)
    if search:
        term = f"%{search}%"
        query = query.filter(
            or_(
                CompanyProfile.company_name.ilike(term),
                CompanyProfile.industry.ilike(term),
                CompanyProfile.hr_contact_name.ilike(term),
                User.email.ilike(term),
            )
        )
    records = query.order_by(CompanyProfile.company_name).all()
    return jsonify(companies=[company.to_dict() for company in records]), 200


@admin_bp.put("/companies/<int:company_id>/approve")
@role_required("admin")
def approve_company(company_id):
    company = db.session.get(CompanyProfile, company_id)
    if company is None:
        return jsonify(error="Company not found"), 404
    company.approval_status = "approved"
    company.rejection_reason = None
    db.session.commit()
    invalidate_drive_cache()
    return jsonify(message="Company approved", company=company.to_dict()), 200


@admin_bp.put("/companies/<int:company_id>/reject")
@role_required("admin")
def reject_company(company_id):
    company = db.session.get(CompanyProfile, company_id)
    if company is None:
        return jsonify(error="Company not found"), 404
    data = request.get_json(silent=True) or {}
    reason = str(data.get("rejection_reason", data.get("reason", ""))).strip()
    if not reason:
        return jsonify(error="rejection_reason is required"), 400
    company.approval_status = "rejected"
    company.rejection_reason = reason
    db.session.commit()
    invalidate_drive_cache()
    return jsonify(message="Company rejected", company=company.to_dict()), 200


@admin_bp.get("/students")
@role_required("admin")
def students():
    query = StudentProfile.query.join(User)
    search = request.args.get("q", "").strip()
    branch = request.args.get("branch", "").strip()
    status = request.args.get("status", "").strip()
    if search:
        term = f"%{search}%"
        query = query.filter(
            or_(
                User.full_name.ilike(term),
                User.email.ilike(term),
                StudentProfile.roll_number.ilike(term),
            )
        )
    if branch:
        query = query.filter(func.lower(StudentProfile.branch) == branch.lower())
    if status:
        if status not in {"placed", "unplaced"}:
            return jsonify(error="Invalid placement status"), 400
        query = query.filter(StudentProfile.placement_status == status)
    records = query.order_by(StudentProfile.roll_number).all()
    return jsonify(students=[student.to_dict() for student in records]), 200


@admin_bp.get("/drives")
@role_required("admin")
def drives():
    close_expired_drives()
    query = PlacementDrive.query
    status = request.args.get("status", "").strip()
    if status:
        if status not in {"pending", "approved", "rejected", "closed"}:
            return jsonify(error="Invalid drive status"), 400
        query = query.filter_by(status=status)
    records = query.order_by(PlacementDrive.created_at.desc()).all()
    return jsonify(drives=[drive.to_dict() for drive in records]), 200


@admin_bp.put("/drives/<int:drive_id>/approve")
@role_required("admin")
def approve_drive(drive_id):
    drive = db.session.get(PlacementDrive, drive_id)
    if drive is None:
        return jsonify(error="Drive not found"), 404
    if drive.company.approval_status != "approved":
        return jsonify(error="The company must be approved first"), 400
    if drive.application_deadline < date.today():
        drive.status = "closed"
        db.session.commit()
        invalidate_drive_cache()
        return jsonify(error="A drive with a passed deadline cannot be approved"), 400
    drive.status = "approved"
    db.session.commit()
    invalidate_drive_cache()
    return jsonify(message="Drive approved", drive=drive.to_dict()), 200


@admin_bp.put("/drives/<int:drive_id>/reject")
@role_required("admin")
def reject_drive(drive_id):
    drive = db.session.get(PlacementDrive, drive_id)
    if drive is None:
        return jsonify(error="Drive not found"), 404
    drive.status = "rejected"
    db.session.commit()
    invalidate_drive_cache()
    return jsonify(message="Drive rejected", drive=drive.to_dict()), 200


@admin_bp.put("/users/<int:user_id>/toggle-active")
@role_required("admin")
def toggle_active(user_id):
    user = db.session.get(User, user_id)
    if user is None:
        return jsonify(error="User not found"), 404
    if user.role == "admin":
        return jsonify(error="The seeded admin cannot be deactivated"), 400
    user.is_active = not user.is_active
    db.session.commit()
    return jsonify(message="User activation updated", user=user.to_dict()), 200


@admin_bp.put("/users/<int:user_id>/blacklist")
@role_required("admin")
def blacklist_user(user_id):
    user = db.session.get(User, user_id)
    if user is None:
        return jsonify(error="User not found"), 404
    if user.role == "admin":
        return jsonify(error="The seeded admin cannot be blacklisted"), 400
    data = request.get_json(silent=True) or {}
    requested = data.get("is_blacklisted")
    if requested is not None and not isinstance(requested, bool):
        return jsonify(error="is_blacklisted must be a boolean"), 400
    user.is_blacklisted = (not user.is_blacklisted) if requested is None else requested
    db.session.commit()
    return jsonify(message="Blacklist status updated", user=user.to_dict()), 200


@admin_bp.get("/applications")
@role_required("admin")
def applications():
    records = Application.query.order_by(Application.application_date.desc()).all()
    return jsonify(
        applications=[
            application.to_dict(include_student=True, include_drive=True)
            for application in records
        ]
    ), 200


@admin_bp.get("/stats")
@role_required("admin")
def stats():
    cached = get_json("admin:stats")
    if cached is not None:
        return jsonify(cached), 200

    application_status = dict(
        db.session.query(Application.status, func.count(Application.id))
        .group_by(Application.status)
        .all()
    )
    drive_status = dict(
        db.session.query(PlacementDrive.status, func.count(PlacementDrive.id))
        .group_by(PlacementDrive.status)
        .all()
    )
    branch_rows = (
        db.session.query(StudentProfile.branch, func.count(StudentProfile.id))
        .filter(StudentProfile.placement_status == "placed")
        .group_by(StudentProfile.branch)
        .order_by(StudentProfile.branch)
        .all()
    )
    company_rows = (
        db.session.query(CompanyProfile.company_name, func.count(Application.id))
        .join(PlacementDrive, PlacementDrive.company_id == CompanyProfile.id)
        .join(Application, Application.drive_id == PlacementDrive.id)
        .filter(Application.status == "selected")
        .group_by(CompanyProfile.id)
        .order_by(func.count(Application.id).desc())
        .all()
    )
    monthly_rows = (
        db.session.query(
            func.strftime("%Y-%m", Application.application_date), func.count(Application.id)
        )
        .group_by(func.strftime("%Y-%m", Application.application_date))
        .order_by(func.strftime("%Y-%m", Application.application_date))
        .all()
    )
    data = {
        "application_status": {
            "labels": list(application_status.keys()),
            "data": list(application_status.values()),
        },
        "drive_status": {
            "labels": list(drive_status.keys()),
            "data": list(drive_status.values()),
        },
        "branch_placements": {
            "labels": [row[0] for row in branch_rows],
            "data": [row[1] for row in branch_rows],
        },
        "company_selections": {
            "labels": [row[0] for row in company_rows],
            "data": [row[1] for row in company_rows],
        },
        "monthly_applications": {
            "labels": [row[0] for row in monthly_rows],
            "data": [row[1] for row in monthly_rows],
        },
    }
    set_json("admin:stats", data)
    return jsonify(data), 200
