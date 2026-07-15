from datetime import date, datetime
from pathlib import Path
from uuid import uuid4

from flask import Blueprint, current_app, g, jsonify, request, send_file
from sqlalchemy.exc import IntegrityError
from werkzeug.utils import secure_filename

from backend.cache import (
    get_json,
    get_value,
    invalidate_admin_cache,
    invalidate_student_applications,
    set_json,
    set_value,
)
from backend.celery_worker import celery
from backend.models import Application, Notification, PlacementDrive, StudentProfile, User, db
from backend.routes import (
    close_expired_drives,
    eligibility_error,
    normalize_email,
    parse_float,
    parse_int,
    role_required,
)
from backend.routes.drives import approved_drive_data


student_bp = Blueprint("student", __name__)
ALLOWED_RESUME_EXTENSIONS = {"pdf", "doc", "docx"}


def _is_eligible_dict(student, drive):
    if student.cgpa < float(drive["min_cgpa"]):
        return False
    if student.branch.casefold() not in {
        branch.casefold() for branch in drive["eligible_branches"]
    }:
        return False
    if student.graduation_year != int(drive["eligible_year"]):
        return False
    return date.today() <= date.fromisoformat(drive["application_deadline"])


@student_bp.get("/dashboard")
@role_required("student")
def dashboard():
    close_expired_drives()
    student = g.current_user.student_profile
    applications = Application.query.filter_by(student_id=student.id).order_by(
        Application.application_date.desc()
    ).all()
    approved = approved_drive_data()
    applied_ids = {application.drive_id for application in applications}
    eligible_count = sum(
        drive["id"] not in applied_ids and _is_eligible_dict(student, drive)
        for drive in approved
    )
    return jsonify(
        profile=student.to_dict(),
        counts={
            "applications": len(applications),
            "eligible_drives": eligible_count,
            "shortlisted": sum(app.status == "shortlisted" for app in applications),
            "selected": sum(app.status == "selected" for app in applications),
        },
        recent_applications=[application.to_dict() for application in applications[:5]],
        upcoming_interviews=[
            application.to_dict()
            for application in applications
            if application.interview_datetime is not None
            and application.status == "shortlisted"
            and application.interview_datetime >= datetime.now()
        ],
    ), 200


@student_bp.route("/profile", methods=["GET", "PUT"])
@role_required("student")
def profile():
    student = g.current_user.student_profile
    if request.method == "GET":
        return jsonify(student=student.to_dict()), 200

    data = request.get_json(silent=True) or {}
    if "full_name" in data:
        name = str(data["full_name"]).strip()
        if not name:
            return jsonify(error="full_name cannot be empty"), 400
        g.current_user.full_name = name
    if "email" in data:
        try:
            email = normalize_email(data["email"])
        except ValueError as exc:
            return jsonify(error=str(exc)), 400
        duplicate = User.query.filter(User.email == email, User.id != g.current_user.id).first()
        if duplicate:
            return jsonify(error="Email is already registered"), 409
        g.current_user.email = email
    if "roll_number" in data:
        roll_number = str(data["roll_number"]).strip()
        if not roll_number:
            return jsonify(error="roll_number cannot be empty"), 400
        duplicate = StudentProfile.query.filter(
            StudentProfile.roll_number == roll_number, StudentProfile.id != student.id
        ).first()
        if duplicate:
            return jsonify(error="Roll number is already registered"), 409
        student.roll_number = roll_number
    if "branch" in data:
        branch = str(data["branch"]).strip()
        if not branch:
            return jsonify(error="branch cannot be empty"), 400
        student.branch = branch
    try:
        if "cgpa" in data:
            student.cgpa = parse_float(data["cgpa"], "cgpa", 0, 10)
        if "graduation_year" in data:
            student.graduation_year = parse_int(
                data["graduation_year"], "graduation_year", 2000
            )
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    if "phone" in data:
        student.phone = str(data["phone"]).strip() or None
    db.session.commit()
    invalidate_admin_cache()
    return jsonify(message="Profile updated", student=student.to_dict()), 200


@student_bp.post("/resume")
@role_required("student")
def upload_resume():
    uploaded = request.files.get("resume") or request.files.get("file")
    if uploaded is None or not uploaded.filename:
        return jsonify(error="A resume file is required"), 400
    filename = secure_filename(uploaded.filename)
    extension = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if extension not in ALLOWED_RESUME_EXTENSIONS:
        return jsonify(error="Resume must be a PDF, DOC, or DOCX file"), 400
    folder = Path(current_app.config["UPLOAD_FOLDER"]) / "resumes"
    folder.mkdir(parents=True, exist_ok=True)
    stored_name = f"student_{g.current_user.id}_{uuid4().hex}.{extension}"
    destination = folder / stored_name
    uploaded.save(destination)
    student = g.current_user.student_profile
    old_path = student.resume_path
    student.resume_path = str(Path("resumes") / stored_name)
    db.session.commit()
    if old_path:
        for root in (
            Path(current_app.config["INSTANCE_PATH"]),
            Path(current_app.config["UPLOAD_FOLDER"]),
        ):
            old_file = (root.resolve() / old_path).resolve()
            if root.resolve() in old_file.parents and old_file.is_file() and old_file != destination:
                old_file.unlink()
                break
    return jsonify(message="Resume uploaded", resume_path=student.resume_path), 201


@student_bp.get("/drives")
@role_required("student")
def drives():
    close_expired_drives()
    search = request.args.get("q", "").strip()
    branch = request.args.get("branch", "").strip()
    eligible_only = request.args.get("eligible_only", "false").lower() in {"1", "true", "yes"}
    raw_min_package = request.args.get("min_package", "").strip()
    try:
        min_package = (
            parse_float(raw_min_package, "min_package", 0) if raw_min_package else None
        )
    except ValueError as exc:
        return jsonify(error=str(exc)), 400

    student = g.current_user.student_profile
    records = approved_drive_data(search, branch, min_package)
    if eligible_only:
        records = [drive for drive in records if _is_eligible_dict(student, drive)]
    applied_ids = {
        row[0]
        for row in db.session.query(Application.drive_id)
        .filter(Application.student_id == student.id)
        .all()
    }
    result = [dict(drive, has_applied=drive["id"] in applied_ids) for drive in records]
    return jsonify(drives=result), 200


@student_bp.post("/drives/<int:drive_id>/apply")
@role_required("student")
def apply_to_drive(drive_id):
    close_expired_drives()
    student = g.current_user.student_profile
    drive = db.session.get(PlacementDrive, drive_id)
    if drive is None or drive.status != "approved":
        return jsonify(error="Drive not found or not open for applications"), 404
    existing = Application.query.filter_by(student_id=student.id, drive_id=drive.id).first()
    if existing:
        return jsonify(error="You have already applied to this drive"), 409
    reason = eligibility_error(student, drive)
    if reason:
        return jsonify(error=reason), 400
    application = Application(student_id=student.id, drive_id=drive.id)
    db.session.add(application)
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return jsonify(error="You have already applied to this drive"), 409
    invalidate_student_applications(student.id)
    return jsonify(message="Application submitted", application=application.to_dict()), 201


@student_bp.get("/applications")
@role_required("student")
def applications():
    student_id = g.current_user.student_profile.id
    key = f"student:{student_id}:apps"
    cached = get_json(key)
    if cached is not None:
        return jsonify(applications=cached), 200
    records = Application.query.filter_by(student_id=student_id).order_by(
        Application.application_date.desc()
    ).all()
    data = [application.to_dict() for application in records]
    set_json(key, data)
    return jsonify(applications=data), 200


@student_bp.get("/notifications")
@role_required("student")
def notifications():
    student_id = g.current_user.student_profile.id
    records = (
        Notification.query.filter_by(student_id=student_id)
        .order_by(Notification.created_at.desc())
        .limit(50)
        .all()
    )
    unread_count = Notification.query.filter_by(
        student_id=student_id, is_read=False
    ).count()
    return jsonify(
        notifications=[notification.to_dict() for notification in records],
        unread_count=unread_count,
    ), 200


@student_bp.put("/notifications/<int:notification_id>/read")
@role_required("student")
def read_notification(notification_id):
    notification = Notification.query.filter_by(
        id=notification_id, student_id=g.current_user.student_profile.id
    ).first()
    if notification is None:
        return jsonify(error="Notification not found"), 404
    notification.is_read = True
    db.session.commit()
    return jsonify(notification=notification.to_dict()), 200


@student_bp.put("/notifications/read-all")
@role_required("student")
def read_all_notifications():
    Notification.query.filter_by(
        student_id=g.current_user.student_profile.id, is_read=False
    ).update({"is_read": True}, synchronize_session=False)
    db.session.commit()
    return jsonify(message="Notifications marked as read"), 200


@student_bp.post("/export")
@role_required("student")
def start_export():
    from backend.tasks import export_student_applications

    try:
        task = export_student_applications.delay(g.current_user.student_profile.id)
    except Exception:
        current_app.logger.exception("Could not enqueue application export")
        return jsonify(error="Export service is temporarily unavailable"), 503
    owner_key = f"export:owner:{task.id}"
    if not set_value(owner_key, str(g.current_user.id), current_app.config["EXPORT_TTL"]):
        task.revoke()
        return jsonify(error="Export service is temporarily unavailable"), 503
    return jsonify(task_id=task.id, status="PENDING"), 202


@student_bp.get("/export/<task_id>")
@role_required("student")
def export_status(task_id):
    if get_value(f"export:owner:{task_id}") != str(g.current_user.id):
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
            download_url=f"/api/student/export/{task_id}?download=1",
        ), 200
    if result.failed():
        return jsonify(task_id=task_id, status="FAILURE", error="Export failed"), 200
    return jsonify(task_id=task_id, status=result.state), 200
