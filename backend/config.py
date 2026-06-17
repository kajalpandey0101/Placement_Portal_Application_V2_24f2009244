import os
from datetime import timedelta
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parent.parent


class Config:
    INSTANCE_PATH = Path(os.getenv("INSTANCE_PATH", BASE_DIR / "instance")).resolve()
    DATABASE_PATH = Path(
        os.getenv("DATABASE_PATH", INSTANCE_PATH / "placement_portal.db")
    ).resolve()

    SECRET_KEY = os.getenv("SECRET_KEY", "local-development-secret-change-me")
    JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY", SECRET_KEY)
    JWT_ACCESS_TOKEN_EXPIRES = timedelta(
        seconds=int(os.getenv("JWT_ACCESS_TOKEN_EXPIRES", "28800"))
    )

    SQLALCHEMY_DATABASE_URI = os.getenv(
        "DATABASE_URL", f"sqlite:///{DATABASE_PATH.as_posix()}"
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {"connect_args": {"check_same_thread": False}}

    REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")
    CELERY_BROKER_URL = os.getenv("CELERY_BROKER_URL", REDIS_URL)
    CELERY_RESULT_BACKEND = os.getenv("CELERY_RESULT_BACKEND", REDIS_URL)
    CACHE_TTL = int(os.getenv("CACHE_TTL", "120"))
    EXPORT_TTL = int(os.getenv("EXPORT_TTL", "86400"))

    ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "admin@ppa.local").strip().lower()
    ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "admin12345")
    ADMIN_NAME = os.getenv("ADMIN_NAME", "Placement Administrator")

    SMTP_HOST = os.getenv("SMTP_HOST", "localhost")
    SMTP_PORT = int(os.getenv("SMTP_PORT", "1025"))
    MAIL_FROM = os.getenv("MAIL_FROM", "noreply@ppa.local")
    DAILY_REMINDER_DAYS = int(os.getenv("DAILY_REMINDER_DAYS", "3"))

    UPLOAD_FOLDER = Path(os.getenv("UPLOAD_FOLDER", INSTANCE_PATH / "uploads")).resolve()
    EXPORT_FOLDER = Path(os.getenv("EXPORT_FOLDER", INSTANCE_PATH / "exports")).resolve()
    REPORT_FOLDER = Path(os.getenv("REPORT_FOLDER", INSTANCE_PATH / "reports")).resolve()
    MAX_CONTENT_LENGTH = int(os.getenv("MAX_UPLOAD_BYTES", str(5 * 1024 * 1024)))
