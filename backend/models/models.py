import sqlite3
from datetime import date, datetime, timezone

from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import Engine, UniqueConstraint, event


db = SQLAlchemy()


@event.listens_for(Engine, "connect")
def enable_sqlite_foreign_keys(dbapi_connection, _connection_record):
    if isinstance(dbapi_connection, sqlite3.Connection):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


def utcnow():
    return datetime.now(timezone.utc).replace(tzinfo=None)


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.Integer, primary_key=True)
    email = db.Column(db.String(255), unique=True, nullable=False, index=True)
    password = db.Column(db.String(255), nullable=False)
    full_name = db.Column(db.String(150), nullable=False)
    role = db.Column(
        db.Enum(
            "admin",
            "company",
            "student",
            name="user_role",
            native_enum=False,
            create_constraint=True,
        ),
        nullable=False,
        index=True,
    )
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    is_blacklisted = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)

    student_profile = db.relationship(
        "StudentProfile", back_populates="user", uselist=False, cascade="all, delete-orphan"
    )
    company_profile = db.relationship(
        "CompanyProfile", back_populates="user", uselist=False, cascade="all, delete-orphan"
    )

    def to_dict(self):
        return {
            "id": self.id,
            "email": self.email,
            "full_name": self.full_name,
            "role": self.role,
            "is_active": self.is_active,
            "is_blacklisted": self.is_blacklisted,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


class StudentProfile(db.Model):
    __tablename__ = "student_profiles"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), unique=True, nullable=False)
    roll_number = db.Column(db.String(50), unique=True, nullable=False, index=True)
    branch = db.Column(db.String(100), nullable=False, index=True)
    cgpa = db.Column(db.Float, nullable=False)
    graduation_year = db.Column(db.Integer, nullable=False)
    phone = db.Column(db.String(30), nullable=True)
    resume_path = db.Column(db.String(500), nullable=True)
    placement_status = db.Column(
        db.Enum(
            "unplaced",
            "placed",
            name="placement_status",
            native_enum=False,
            create_constraint=True,
        ),
        nullable=False,
        default="unplaced",
        index=True,
    )

    user = db.relationship("User", back_populates="student_profile")
    applications = db.relationship(
        "Application", back_populates="student", cascade="all, delete-orphan"
    )
    notifications = db.relationship(
        "Notification", back_populates="student", cascade="all, delete-orphan"
    )

    def to_dict(self, include_user=True):
        data = {
            "id": self.id,
            "user_id": self.user_id,
            "roll_number": self.roll_number,
            "branch": self.branch,
            "cgpa": self.cgpa,
            "graduation_year": self.graduation_year,
            "phone": self.phone,
            "resume_path": self.resume_path,
            "placement_status": self.placement_status,
        }
        if include_user:
            data["user"] = self.user.to_dict()
        return data


class CompanyProfile(db.Model):
    __tablename__ = "company_profiles"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), unique=True, nullable=False)
    company_name = db.Column(db.String(200), nullable=False, index=True)
    hr_contact_name = db.Column(db.String(150), nullable=False)
    hr_phone = db.Column(db.String(30), nullable=True)
    website = db.Column(db.String(300), nullable=True)
    industry = db.Column(db.String(150), nullable=True)
    description = db.Column(db.Text, nullable=True)
    approval_status = db.Column(
        db.Enum(
            "pending",
            "approved",
            "rejected",
            name="company_approval_status",
            native_enum=False,
            create_constraint=True,
        ),
        nullable=False,
        default="pending",
        index=True,
    )
    rejection_reason = db.Column(db.Text, nullable=True)

    user = db.relationship("User", back_populates="company_profile")
    drives = db.relationship(
        "PlacementDrive", back_populates="company", cascade="all, delete-orphan"
    )

    def to_dict(self, include_user=True):
        data = {
            "id": self.id,
            "user_id": self.user_id,
            "company_name": self.company_name,
            "hr_contact_name": self.hr_contact_name,
            "hr_phone": self.hr_phone,
            "website": self.website,
            "industry": self.industry,
            "description": self.description,
            "approval_status": self.approval_status,
            "rejection_reason": self.rejection_reason,
        }
        if include_user:
            data["user"] = self.user.to_dict()
        return data


class PlacementDrive(db.Model):
    __tablename__ = "placement_drives"

    id = db.Column(db.Integer, primary_key=True)
    company_id = db.Column(
        db.Integer, db.ForeignKey("company_profiles.id"), nullable=False, index=True
    )
    job_title = db.Column(db.String(200), nullable=False, index=True)
    job_description = db.Column(db.Text, nullable=False)
    location = db.Column(db.String(200), nullable=False)
    package_lpa = db.Column(db.Float, nullable=False)
    min_cgpa = db.Column(db.Float, nullable=False)
    eligible_branches = db.Column(db.Text, nullable=False)
    eligible_year = db.Column(db.Integer, nullable=False)
    application_deadline = db.Column(db.Date, nullable=False, index=True)
    drive_date = db.Column(db.Date, nullable=True)
    status = db.Column(
        db.Enum(
            "pending",
            "approved",
            "rejected",
            "closed",
            name="drive_status",
            native_enum=False,
            create_constraint=True,
        ),
        nullable=False,
        default="pending",
        index=True,
    )
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)

    company = db.relationship("CompanyProfile", back_populates="drives")
    applications = db.relationship(
        "Application", back_populates="drive", cascade="all, delete-orphan"
    )

    def branch_list(self):
        return [value.strip() for value in self.eligible_branches.split(",") if value.strip()]

    def to_dict(self, include_company=True):
        data = {
            "id": self.id,
            "company_id": self.company_id,
            "job_title": self.job_title,
            "job_description": self.job_description,
            "location": self.location,
            "package_lpa": self.package_lpa,
            "min_cgpa": self.min_cgpa,
            "eligible_branches": self.branch_list(),
            "eligible_year": self.eligible_year,
            "application_deadline": self.application_deadline.isoformat(),
            "drive_date": self.drive_date.isoformat() if self.drive_date else None,
            "status": self.status,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }
        if include_company:
            data["company"] = self.company.to_dict(include_user=False)
        return data


class Application(db.Model):
    __tablename__ = "applications"
    __table_args__ = (
        UniqueConstraint("student_id", "drive_id", name="uq_application_student_drive"),
    )

    id = db.Column(db.Integer, primary_key=True)
    student_id = db.Column(
        db.Integer, db.ForeignKey("student_profiles.id"), nullable=False, index=True
    )
    drive_id = db.Column(
        db.Integer, db.ForeignKey("placement_drives.id"), nullable=False, index=True
    )
    application_date = db.Column(db.Date, nullable=False, default=date.today)
    status = db.Column(
        db.Enum(
            "applied",
            "shortlisted",
            "selected",
            "rejected",
            name="application_status",
            native_enum=False,
            create_constraint=True,
        ),
        nullable=False,
        default="applied",
        index=True,
    )
    interview_datetime = db.Column(db.DateTime, nullable=True)
    remarks = db.Column(db.Text, nullable=True)
    last_updated = db.Column(db.DateTime, nullable=False, default=utcnow, onupdate=utcnow)

    student = db.relationship("StudentProfile", back_populates="applications")
    drive = db.relationship("PlacementDrive", back_populates="applications")

    def to_dict(self, include_student=False, include_drive=True):
        data = {
            "id": self.id,
            "student_id": self.student_id,
            "drive_id": self.drive_id,
            "application_date": self.application_date.isoformat(),
            "status": self.status,
            "interview_datetime": (
                self.interview_datetime.isoformat() if self.interview_datetime else None
            ),
            "remarks": self.remarks,
            "last_updated": self.last_updated.isoformat() if self.last_updated else None,
        }
        if include_student:
            data["student"] = self.student.to_dict()
        if include_drive:
            data["drive"] = self.drive.to_dict()
        return data


class Notification(db.Model):
    __tablename__ = "notifications"

    id = db.Column(db.Integer, primary_key=True)
    student_id = db.Column(
        db.Integer, db.ForeignKey("student_profiles.id"), nullable=False, index=True
    )
    application_id = db.Column(
        db.Integer, db.ForeignKey("applications.id"), nullable=False, index=True
    )
    title = db.Column(db.String(200), nullable=False)
    message = db.Column(db.Text, nullable=False)
    is_read = db.Column(db.Boolean, nullable=False, default=False, index=True)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)

    student = db.relationship("StudentProfile", back_populates="notifications")
    application = db.relationship("Application")

    def to_dict(self):
        return {
            "id": self.id,
            "application_id": self.application_id,
            "title": self.title,
            "message": self.message,
            "is_read": self.is_read,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "application_status": self.application.status,
            "job_title": self.application.drive.job_title,
            "company_name": self.application.drive.company.company_name,
        }
