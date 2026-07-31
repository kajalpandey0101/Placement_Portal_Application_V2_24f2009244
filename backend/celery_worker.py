from celery import Celery, Task
from celery.schedules import crontab

from .config import Config


celery = Celery(
    "placement_portal",
    broker=Config.CELERY_BROKER_URL,
    backend=Config.CELERY_RESULT_BACKEND,
)


class FlaskContextTask(Task):
    _flask_app = None

    def __call__(self, *args, **kwargs):
        if self._flask_app is None:
            from .app import create_app

            self._flask_app = create_app(configure_jobs=False)
        with self._flask_app.app_context():
            return self.run(*args, **kwargs)


celery.Task = FlaskContextTask
celery.conf.update(
    broker_url=Config.CELERY_BROKER_URL,
    result_backend=Config.CELERY_RESULT_BACKEND,
    task_track_started=True,
    result_expires=Config.EXPORT_TTL,
    timezone="UTC",
    enable_utc=True,
    imports=("backend.tasks",),
    beat_schedule={
        "daily-placement-reminders": {
            "task": "backend.tasks.send_daily_reminders",
            "schedule": crontab(hour=18, minute=0),
        },
        "monthly-admin-report": {
            "task": "backend.tasks.send_monthly_report",
            "schedule": crontab(day_of_month=1, hour=8, minute=0),
        },
    },
)
