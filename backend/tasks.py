import csv
import html
import smtplib
from datetime import date, timedelta
from email.mime.multipart import MIMEMultipart
from email.mime.application import MIMEApplication
from email.mime.text import MIMEText
from pathlib import Path

from flask import current_app
from sqlalchemy import func

from backend.celery_worker import celery
from backend.models import Application, CompanyProfile, PlacementDrive, StudentProfile, User, db
from backend.routes import close_expired_drives, eligibility_error


def _csv_value(value):
    text = "" if value is None else str(value)
    if text.startswith(("=", "+", "-", "@", "\t", "\r")):
        return f"'{text}"
    return text


def _send_email(to_address, subject, body, subtype="plain", attachments=None):
    message = MIMEMultipart("mixed")
    message["Subject"] = subject
    message["From"] = current_app.config["MAIL_FROM"]
    message["To"] = to_address
    message.attach(MIMEText(body, subtype, "utf-8"))
    for attachment_path in attachments or []:
        path = Path(attachment_path)
        with path.open("rb") as attachment_file:
            attachment = MIMEApplication(attachment_file.read(), Name=path.name)
        attachment.add_header("Content-Disposition", "attachment", filename=path.name)
        message.attach(attachment)
    with smtplib.SMTP(
        current_app.config["SMTP_HOST"], current_app.config["SMTP_PORT"], timeout=15
    ) as smtp:
        smtp.sendmail(message["From"], [to_address], message.as_string())


@celery.task(name="backend.tasks.export_student_applications")
def export_student_applications(student_id):
    student = db.session.get(StudentProfile, student_id)
    if student is None:
        raise ValueError("Student not found")
    folder = Path(current_app.config["EXPORT_FOLDER"])
    folder.mkdir(parents=True, exist_ok=True)
    filename = f"applications_student_{student.id}_{date.today().isoformat()}.csv"
    destination = folder / filename
    applications = Application.query.filter_by(student_id=student.id).order_by(
        Application.application_date
    ).all()
    with destination.open("w", newline="", encoding="utf-8") as csv_file:
        writer = csv.writer(csv_file)
        writer.writerow(
            [
                "Student ID",
                "Company Name",
                "Drive Title",
                "Job Title",
                "Application Status",
                "Application Date",
                "Last Updated",
            ]
        )
        for application in applications:
            writer.writerow(
                [_csv_value(value) for value in [
                    student.roll_number,
                    application.drive.company.company_name,
                    application.drive.job_title,
                    application.drive.job_title,
                    application.status,
                    application.application_date.isoformat(),
                    application.last_updated.isoformat(),
                ]]
            )
    _send_email(
        student.user.email,
        "Your placement application export is ready",
        "Your requested placement application CSV is attached to this email.",
        attachments=[destination],
    )
    return {"filename": filename}


@celery.task(name="backend.tasks.export_company_applicants")
def export_company_applicants(company_id):
    company = db.session.get(CompanyProfile, company_id)
    if company is None:
        raise ValueError("Company not found")
    folder = Path(current_app.config["EXPORT_FOLDER"])
    folder.mkdir(parents=True, exist_ok=True)
    filename = f"applicants_company_{company.id}_{date.today().isoformat()}.csv"
    destination = folder / filename
    applications = (
        Application.query.join(PlacementDrive)
        .filter(PlacementDrive.company_id == company.id)
        .order_by(PlacementDrive.job_title, Application.application_date)
        .all()
    )
    with destination.open("w", newline="", encoding="utf-8") as csv_file:
        writer = csv.writer(csv_file)
        writer.writerow(
            [
                "Student Name",
                "Roll Number",
                "Email",
                "Branch",
                "CGPA",
                "Graduation Year",
                "Drive",
                "Application Status",
                "Application Date",
                "Interview Date and Time",
                "Remarks",
            ]
        )
        for application in applications:
            student = application.student
            writer.writerow(
                [_csv_value(value) for value in [
                    student.user.full_name,
                    student.roll_number,
                    student.user.email,
                    student.branch,
                    student.cgpa,
                    student.graduation_year,
                    application.drive.job_title,
                    application.status,
                    application.application_date.isoformat(),
                    application.interview_datetime.isoformat()
                    if application.interview_datetime
                    else "",
                    application.remarks or "",
                ]]
            )
    _send_email(
        company.user.email,
        "Your placement applicant export is ready",
        "The CSV containing applicants across your placement drives is attached.",
        attachments=[destination],
    )
    return {"filename": filename}


@celery.task(name="backend.tasks.send_daily_reminders")
def send_daily_reminders():
    closed = close_expired_drives()
    today = date.today()
    end_date = today + timedelta(days=current_app.config["DAILY_REMINDER_DAYS"])
    drives = PlacementDrive.query.filter(
        PlacementDrive.status == "approved",
        PlacementDrive.application_deadline >= today,
        PlacementDrive.application_deadline <= end_date,
    ).all()
    students = (
        StudentProfile.query.join(User)
        .filter(User.is_active.is_(True), User.is_blacklisted.is_(False))
        .all()
    )
    sent = 0
    for student in students:
        applied_ids = {application.drive_id for application in student.applications}
        eligible = [
            drive
            for drive in drives
            if drive.id not in applied_ids and eligibility_error(student, drive) is None
        ]
        if not eligible:
            continue
        lines = ["The following eligible placement drives close soon:", ""]
        lines.extend(
            f"- {drive.company.company_name}: {drive.job_title} (deadline {drive.application_deadline})"
            for drive in eligible
        )
        _send_email(student.user.email, "Placement drive deadline reminder", "\n".join(lines))
        sent += 1
    return {"emails_sent": sent, "drives_closed": closed}


def _previous_month_range(today):
    first_this_month = today.replace(day=1)
    last_previous_month = first_this_month - timedelta(days=1)
    return last_previous_month.replace(day=1), first_this_month


@celery.task(name="backend.tasks.send_monthly_report")
def send_monthly_report():
    start, end = _previous_month_range(date.today())
    drives = PlacementDrive.query.filter(
        PlacementDrive.drive_date >= start, PlacementDrive.drive_date < end
    ).all()
    applications = Application.query.filter(
        Application.application_date >= start, Application.application_date < end
    ).all()
    shortlisted = sum(application.status == "shortlisted" for application in applications)
    selected = sum(application.status == "selected" for application in applications)
    company_rows = (
        db.session.query(CompanyProfile.company_name, func.count(Application.id))
        .join(PlacementDrive, PlacementDrive.company_id == CompanyProfile.id)
        .join(Application, Application.drive_id == PlacementDrive.id)
        .filter(
            Application.status == "selected",
            Application.application_date >= start,
            Application.application_date < end,
        )
        .group_by(CompanyProfile.id)
        .order_by(func.count(Application.id).desc())
        .all()
    )
    branch_rows = (
        db.session.query(StudentProfile.branch, func.count(Application.id))
        .join(Application, Application.student_id == StudentProfile.id)
        .filter(
            Application.status == "selected",
            Application.application_date >= start,
            Application.application_date < end,
        )
        .group_by(StudentProfile.branch)
        .order_by(StudentProfile.branch)
        .all()
    )

    company_items = "".join(
        f"<li>{html.escape(name)}: {count} selection(s)</li>" for name, count in company_rows
    ) or "<li>No selections</li>"
    branch_items = "".join(
        f"<li>{html.escape(branch)}: {count} placement(s)</li>"
        for branch, count in branch_rows
    ) or "<li>No placements</li>"
    report = f"""<!doctype html>
<html><head><meta charset="utf-8"><title>Monthly Placement Report</title></head>
<body>
<h1>Monthly Placement Report: {start.strftime('%B %Y')}</h1>
<table border="1" cellpadding="6" cellspacing="0">
<tr><th>Drives conducted</th><td>{len(drives)}</td></tr>
<tr><th>Applications received</th><td>{len(applications)}</td></tr>
<tr><th>Students currently shortlisted</th><td>{shortlisted}</td></tr>
<tr><th>Students selected</th><td>{selected}</td></tr>
</table>
<h2>Top recruiting companies</h2><ol>{company_items}</ol>
<h2>Branch-wise placement summary</h2><ul>{branch_items}</ul>
</body></html>"""
    folder = Path(current_app.config["REPORT_FOLDER"])
    folder.mkdir(parents=True, exist_ok=True)
    filename = f"monthly_report_{start.strftime('%Y_%m')}.html"
    (folder / filename).write_text(report, encoding="utf-8")
    admin = User.query.filter_by(role="admin").first()
    if admin is None:
        raise ValueError("Seeded admin not found")
    _send_email(admin.email, f"Placement report - {start.strftime('%B %Y')}", report, "html")
    return {"filename": filename, "recipient": admin.email}
