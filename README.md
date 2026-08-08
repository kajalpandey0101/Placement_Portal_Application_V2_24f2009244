# Placement Portal Application V2

A local Flask REST API and Vue 3 SPA for placement administration, backed by SQLite, Redis, and Celery. Mailpit captures all development email; no cloud service is required.

## Start With Docker

Requirements: Docker Desktop (or Docker Engine with Compose v2).

```bash
docker compose up --build
```

The first startup creates `/app/instance/placement.db` from the SQLAlchemy models and seeds the single administrator. Startup is idempotent. Application source is bind-mounted into all Python services; Flask runs in debug/reload mode, while worker or beat processes must be restarted after task code changes (`docker compose restart worker beat`).

To customize local values, copy `.env.example` to `.env` before starting. Compose includes development defaults, so this is optional.

Default administrator:

- Email: `admin@ppa.local`
- Password: `Admin@123`

Change `ADMIN_PASSWORD`, `SECRET_KEY`, and `JWT_SECRET_KEY` outside a throwaway local environment. Changing the admin variables after the database has been seeded does not rewrite the existing account.

## Service Ports

| Service | Address | Purpose |
|---|---|---|
| Web | <http://localhost:5000> | Flask API and Vue SPA |
| Redis | `localhost:6379` | Cache, Celery broker, and result backend |
| Mailpit SMTP | `localhost:1025` | Local outbound SMTP |
| Mailpit UI | <http://localhost:8025> | Captured reminder and report email |

Check readiness with `docker compose ps`. Follow all logs with `docker compose logs -f`, or one service with `docker compose logs -f web`.

## Run Without Docker

The fallback needs Python 3.11, a local Redis 7-compatible server on port 6379, and Mailpit on SMTP port 1025/UI port 8025. Run each long-lived command in a separate terminal from the repository root.

1. Create the virtual environment and install the pinned backend dependencies.

   ```bash
   python -m venv .venv
   # Linux/macOS
   source .venv/bin/activate
   # Windows PowerShell (use this instead)
   .\.venv\Scripts\Activate.ps1
   pip install -r backend/requirements.txt
   ```

2. Start Redis and Mailpit using their local executables.

   ```bash
   redis-server
   mailpit
   ```

3. Set the application environment. On Linux/macOS:

   ```bash
   export FLASK_APP=backend.app
   export FLASK_DEBUG=1
   export SECRET_KEY=local-development-secret
   export JWT_SECRET_KEY=local-development-jwt-secret
   export DATABASE_URL="sqlite:///$PWD/instance/placement.db"
   export SQLALCHEMY_DATABASE_URI="$DATABASE_URL"
   export REDIS_URL=redis://localhost:6379/0
   export CACHE_REDIS_URL=redis://localhost:6379/0
   export CELERY_BROKER_URL=redis://localhost:6379/0
   export CELERY_RESULT_BACKEND=redis://localhost:6379/0
   export SMTP_HOST=localhost
   export SMTP_PORT=1025
   export ADMIN_EMAIL=admin@ppa.local
   export ADMIN_PASSWORD=Admin@123
   ```

   On Windows PowerShell:

   ```powershell
   $env:FLASK_APP = "backend.app"
   $env:FLASK_DEBUG = "1"
   $env:SECRET_KEY = "local-development-secret"
   $env:JWT_SECRET_KEY = "local-development-jwt-secret"
   $dbPath = (Join-Path (Get-Location) "instance/placement.db").Replace("\", "/")
   $env:DATABASE_URL = "sqlite:///$dbPath"
   $env:SQLALCHEMY_DATABASE_URI = $env:DATABASE_URL
   $env:REDIS_URL = "redis://localhost:6379/0"
   $env:CACHE_REDIS_URL = $env:REDIS_URL
   $env:CELERY_BROKER_URL = $env:REDIS_URL
   $env:CELERY_RESULT_BACKEND = $env:REDIS_URL
   $env:SMTP_HOST = "localhost"
   $env:SMTP_PORT = "1025"
   $env:ADMIN_EMAIL = "admin@ppa.local"
   $env:ADMIN_PASSWORD = "Admin@123"
   ```

4. Create the instance directory once, then start Flask. Application startup creates the schema and seeds the administrator; no migration or SQL import command is required.

   ```bash
   mkdir -p instance                         # Linux/macOS
   # New-Item -ItemType Directory -Force instance  # Windows PowerShell
   flask run --debug --host 0.0.0.0 --port 5000
   ```

5. Start the Celery processes in two more activated terminals with the same environment variables.

   ```bash
   celery --app=backend.celery_worker:celery worker --loglevel=info
   celery --app=backend.celery_worker:celery beat --loglevel=info
   ```

Celery's prefork pool is not supported well on Windows. Add `--pool=solo` to the worker command when running natively on Windows.

## Celery Demo

The scheduled task registration names are `backend.tasks.send_daily_reminders` and `backend.tasks.send_monthly_report`. Trigger them immediately instead of waiting for beat:

```bash
docker compose exec worker celery --app=backend.celery_worker:celery call backend.tasks.send_daily_reminders
docker compose exec worker celery --app=backend.celery_worker:celery call backend.tasks.send_monthly_report
```

Without Docker, run the same `celery ... call ...` commands without `docker compose exec worker`. Watch `docker compose logs -f worker` and open Mailpit at <http://localhost:8025> to verify delivery.

The CSV export is intentionally user-triggered. Sign in as a student and use **Export applications** in the student dashboard, or call `POST /api/student/export` with that student's authentication token. The endpoint returns a task ID immediately; poll `GET /api/student/export/<task_id>` until it reports completion, then use the returned download URL.

Companies can export applicants across their own drives from the company dashboard. `POST /api/company/export` returns a task ID; poll `GET /api/company/export/<task_id>`. Student and company CSV exports are attached directly to the completion email captured by Mailpit, with an authenticated portal download retained as a fallback.

## Tables And Relationships

This is the plain-text relationship list from which an ER diagram can be drawn:

- `users`: one row per admin, company, or student; role differentiates account type. `email` is unique.
- `student_profiles`: one-to-one with `users` through unique `student_profiles.user_id -> users.id`.
- `company_profiles`: one-to-one with `users` through unique `company_profiles.user_id -> users.id`.
- `placement_drives`: many-to-one with `company_profiles` through `placement_drives.company_id -> company_profiles.id`; one company can own many drives.
- `applications`: many-to-one with `student_profiles` through `applications.student_id -> student_profiles.id` and many-to-one with `placement_drives` through `applications.drive_id -> placement_drives.id`.
- `notifications`: many-to-one with `student_profiles` through `notifications.student_id -> student_profiles.id` and many-to-one with `applications` through `notifications.application_id -> applications.id`; company application updates create unread student notifications.
- `student_profiles` and `placement_drives` therefore have a many-to-many relationship through `applications`. The database has a unique constraint on `(applications.student_id, applications.drive_id)`.

## Cache Demo

Redis caches approved drive listings, admin dashboard counts, and admin statistics with explicit TTLs. To demonstrate cold versus warm behavior:

1. Sign in and open the browser developer tools **Network** panel.
2. Load an approved-drive listing or the admin dashboard twice and compare request timings; the first request is cold and the second is warm.
3. Inspect cache keys and remaining TTLs with `docker compose exec redis redis-cli --scan` and `docker compose exec redis redis-cli TTL <key>`.
4. Perform the related write, such as approving/creating a drive or submitting an application, then inspect the keys and reload. Relevant keys should be invalidated and rebuilt, while unrelated cached data remains.

For a repeatable cold run, clear only cache database 0 with `docker compose exec redis redis-cli FLUSHDB`. This also clears queued Celery messages/results, so do it only when no job is running.

## Persistence And Reset

SQLite is stored in the named volume mounted at `/app/instance`; the database file is `/app/instance/placement.db`. Redis append-only data is stored in a separate named volume.

```bash
docker compose down       # stop containers; keep SQLite and Redis data
docker compose up         # restart with existing data
docker compose down -v    # delete both named volumes and fully reset
docker compose up --build # recreate schema and seed one fresh admin
```

For a native reset, stop Flask and Celery, delete `instance/placement.db`, optionally run `redis-cli FLUSHALL`, and restart the processes. Never commit the generated database.

## Backend Integration Contract

The infrastructure expects `backend/entrypoint.sh` to initialize/seed idempotently and start Flask on `0.0.0.0:5000`, `backend.app` to expose the `create_app` factory, and `backend.celery_worker` to expose a Celery object named `celery`. It expects scheduled task names `backend.tasks.send_daily_reminders` and `backend.tasks.send_monthly_report`. These paths follow `PROJECT.md`; if implementation names differ, update the Compose commands and Celery demo commands together.
