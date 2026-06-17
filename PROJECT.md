# PROJECT.md — Placement Portal Application (PPA) V2

> **This file is the contract.** Any instruction inside this file overrides your defaults, your training habits, and any "better idea" you may have. If a requested feature cannot be built within these constraints, **stop and ask** — do not substitute a different library, framework, or database.

---

## 0. TL;DR for the agent

Build a **Flask REST API + Vue 3 (CDN) SPA** placement portal with three roles (Admin, Company, Student), **SQLite** created programmatically, **Redis** caching, and **Celery + Redis** for scheduled + async jobs. Everything must run **locally with no cloud services**. Deliverable is a single zip with an exact folder structure.

---

## 1. HARD CONSTRAINTS (violating any of these = automatic project failure)

### 1.1 Allowed stack — this is an ALLOWLIST, not a suggestion

| Layer | Allowed | Notes |
|---|---|---|
| Backend API | **Flask** | REST/JSON only |
| Frontend | **Vue 3** | CDN build preferred; Vue CLI/Vite **only if genuinely required** |
| Templating | **Jinja2** | ONLY for the single entry-point HTML. **NOT for UI rendering.** |
| Styling | **Bootstrap 5** | No Tailwind, no Bulma, no Material, no custom CSS framework. Plain custom CSS in one file is acceptable. |
| Database | **SQLite** | No Postgres, MySQL, MongoDB, Supabase, ORM-backed cloud DB |
| Cache | **Redis** | With explicit expiry |
| Jobs | **Celery + Redis** | Broker = Redis, backend = Redis |
| Auth | Flask-Security-Too (session/token) **or** Flask-JWT-Extended | Pick ONE. Do not mix. |
| ORM | Flask-SQLAlchemy | Models define the schema |
| Charts (optional) | Chart.js | Via CDN only |
| PDF (optional) | WeasyPrint or ReportLab | Only if PDF reports are implemented |
| Containerization | **Docker + Docker Compose** | Required. See §1.3 — everything starts with one command. |

### 1.2 Explicitly FORBIDDEN

- ❌ Any frontend framework other than Vue (no React, Angular, Svelte, HTMX, Alpine).
- ❌ Any CSS framework other than Bootstrap.
- ❌ Any database other than SQLite.
- ❌ **Creating the DB manually** (DB Browser for SQLite, raw `.sql` dump imports, hand-crafted `.db` file committed to the repo). The database **must** be created programmatically from model definitions at app startup / via a setup script.
- ❌ Committing a pre-populated `.db` file as the source of truth. A seed script is the source of truth.
- ❌ Jinja2 templates used to render dashboards, lists, forms, or any UI. Jinja renders **one** file: the SPA entry point.
- ❌ Server-side rendered pages, `render_template` for anything except `index.html`.
- ❌ Cloud deployment, externally hosted DB (Supabase/Neon/PlanetScale), hosted Redis (Upstash/Redis Cloud), third-party auth (OAuth/Firebase/Auth0). Containers are fine; they must all run locally.
- ❌ Admin self-registration endpoint. Admin is seeded in code, exactly one, identified by role.
- ❌ Storing plaintext passwords. Use the hashing provided by the chosen auth library.
- ❌ Adding npm packages "for convenience" (lodash, axios wrappers, UI kits). Use `fetch`.

### 1.3 Runtime constraint — fully dockerized, one command

Everything runs **locally, in containers**. The entire system must start with a single command:

```bash
docker compose up --build
```

**Required services in `docker-compose.yml`:**

| Service | Purpose | Notes |
|---|---|---|
| `web` | Flask API + serves the SPA entry point | exposes port `5000` |
| `redis` | cache + Celery broker/backend | official `redis:7-alpine`, port `6379` |
| `worker` | Celery worker | consumes async + scheduled tasks |
| `beat` | Celery beat scheduler | fires daily + monthly jobs |
| `mail` | local SMTP catcher (MailHog or equivalent) | UI on `8025`, SMTP on `1025` |

**Container rules:**

1. **One command only.** No manual `flask db init`, no "now open another terminal and run celery". Migrations/seeding run automatically on `web` startup via an entrypoint script.
2. **Idempotent startup.** `docker compose up` a second time must not duplicate the admin user or wipe existing data.
3. **Named volumes** for the SQLite file and Redis data so state survives `docker compose down` (but is cleared by `docker compose down -v`).
4. **Bind-mount the source** into `web`/`worker` and run Flask in debug/reload mode so code edits apply live — the project will be modified during a live demo.
5. `worker` and `beat` must **wait for** `redis` to be healthy (`depends_on` with a healthcheck), not crash-loop.
6. All config via environment variables in `docker-compose.yml` (or a committed `.env.example`). No hardcoded hostnames — Redis is reachable at `redis://redis:6379/0`, not `localhost`.
7. **Fallback path must still work.** Document in `README.md` how to run the same stack without Docker (venv + local Redis + `flask run` + `celery worker` + `celery beat`). If Docker is unavailable on the examiner's machine, the project must still be runnable.
8. Images must build offline-friendly and fast: pin `python:3.11-slim`, copy `requirements.txt` and install **before** copying source, so layer caching works.
9. Do **not** containerize away the constraints — SQLite stays SQLite, Redis stays Redis, no Postgres container "because it's easier in Docker".

---

## 2. MANDATORY FOLDER STRUCTURE

Root folder name and zip name **must** be `project_name_2XfXXXXXX` (roll number substituted). Unzipping must produce the root folder directly — **not** a nested wrapper folder.

```
project_name_2XfXXXXXX/
├── frontend/
│   ├── src/
│   │   └── components/
│   │       ├── file1.vue        # or .js component files if CDN-based
│   │       └── file2.vue
│   └── index.html               # SPA entry (served via Jinja from backend)
├── backend/
│   ├── routes/
│   │   ├── auth.py
│   │   ├── admin.py
│   │   ├── company.py
│   │   ├── student.py
│   │   └── drives.py
│   ├── models/
│   │   └── models.py
│   ├── app.py                   # application factory / entry point
│   ├── config.py
│   ├── celery_worker.py
│   ├── tasks.py
│   ├── cache.py
│   ├── entrypoint.sh            # creates DB + seeds admin, then starts Flask
│   └── requirements.txt
├── instance/                    # SQLite file generated here at runtime (gitignored)
├── Dockerfile                   # single image reused by web / worker / beat
├── docker-compose.yml
├── .dockerignore
├── .env.example
└── README.md                    # run instructions (Docker + non-Docker fallback)
```

**Rules:**
- `app.py` lives at `backend/app.py`. Do not move it.
- Route files go in `backend/routes/` as Flask Blueprints. One blueprint per file.
- Models go in `backend/models/`. No model definitions inside route files.
- No `venv/`, `__pycache__/`, `node_modules/`, `.git/`, or `.db` files in the final zip.

---

## 3. DATA MODEL

**One unified `User` table** differentiates all roles. Do not create three separate login tables.

### 3.1 `User`
| Field | Type | Notes |
|---|---|---|
| id | int PK | |
| email | str unique, not null | login identifier |
| password | str not null | hashed |
| full_name | str | |
| role | enum: `admin` / `company` / `student` | |
| is_active | bool default True | deactivation flag |
| is_blacklisted | bool default False | |
| created_at | datetime | |

### 3.2 `StudentProfile` (1:1 with User)
`id`, `user_id` FK, `roll_number` (unique), `branch`, `cgpa` (float), `graduation_year` (int), `phone`, `resume_path` (str, nullable), `placement_status` (`unplaced`/`placed`).

### 3.3 `CompanyProfile` (1:1 with User)
`id`, `user_id` FK, `company_name`, `hr_contact_name`, `hr_phone`, `website`, `industry`, `description`, `approval_status` (`pending`/`approved`/`rejected`), `rejection_reason` (nullable).

### 3.4 `PlacementDrive`
`id`, `company_id` FK → CompanyProfile, `job_title`, `job_description`, `location`, `package_lpa` (float), `min_cgpa` (float), `eligible_branches` (comma-separated string or JSON string), `eligible_year` (int), `application_deadline` (date), `drive_date` (date, nullable), `status` (`pending`/`approved`/`rejected`/`closed`), `created_at`.

### 3.5 `Application`
`id`, `student_id` FK, `drive_id` FK, `application_date`, `status` (`applied`/`shortlisted`/`selected`/`rejected`), `interview_datetime` (nullable), `remarks` (nullable), `last_updated`.
- **Unique constraint on `(student_id, drive_id)`** — enforced at DB level, not just in Python.

### 3.6 Seeding (programmatic, on first run)
1. `db.create_all()` from models.
2. Create the single admin: e.g. `admin@ppa.local` / password from config. **Idempotent** — re-running must not create a duplicate admin.
3. Optionally seed a few demo students/companies/drives behind a `--demo` flag.

---

## 4. ROLE PERMISSIONS MATRIX

| Capability | Admin | Company | Student |
|---|:--:|:--:|:--:|
| Register | ❌ (seeded) | ✅ | ✅ |
| Approve/reject company registration | ✅ | ❌ | ❌ |
| Approve/reject placement drive | ✅ | ❌ | ❌ |
| Create placement drive | ❌ | ✅ (only if company approved) | ❌ |
| View all students/companies/drives | ✅ | ❌ | ❌ |
| Search students/companies | ✅ | ❌ | ❌ |
| Blacklist / deactivate users | ✅ | ❌ | ❌ |
| View reports & statistics | ✅ | own drives only | own history only |
| View applicants to a drive | ✅ | ✅ (own drives) | ❌ |
| Shortlist / select / reject applicant | ❌ | ✅ (own drives) | ❌ |
| Schedule interview | ❌ | ✅ (own drives) | ❌ |
| Apply to a drive | ❌ | ❌ | ✅ (if eligible) |
| View approved drives + search/filter | ✅ | — | ✅ |
| Edit own profile / upload resume | — | ✅ | ✅ |
| Export own application history (CSV) | — | — | ✅ |

**Enforce RBAC server-side on every endpoint via a decorator.** Hiding a button in Vue is not access control.

---

## 5. API ENDPOINTS (REST, JSON, prefix `/api`)

Return proper status codes: `200/201` success, `400` validation, `401` unauthenticated, `403` wrong role, `404` missing, `409` duplicate.

**Auth**
- `POST /api/register/student`
- `POST /api/register/company`
- `POST /api/login`
- `POST /api/logout`
- `GET  /api/me`

**Admin**
- `GET  /api/admin/dashboard` → counts: students, companies, drives, applications, selections
- `GET  /api/admin/companies?status=&q=`
- `PUT  /api/admin/companies/<id>/approve`
- `PUT  /api/admin/companies/<id>/reject`
- `GET  /api/admin/students?q=&branch=&status=`
- `GET  /api/admin/drives?status=`
- `PUT  /api/admin/drives/<id>/approve`
- `PUT  /api/admin/drives/<id>/reject`
- `PUT  /api/admin/users/<id>/toggle-active`
- `PUT  /api/admin/users/<id>/blacklist`
- `GET  /api/admin/applications`
- `GET  /api/admin/stats` → chart-ready aggregates

**Company**
- `GET  /api/company/dashboard`
- `GET/PUT /api/company/profile`
- `POST /api/company/drives`
- `GET/PUT/DELETE /api/company/drives/<id>`
- `GET  /api/company/drives/<id>/applications`
- `PUT  /api/company/applications/<id>/status` (body: status, interview_datetime, remarks)

**Student**
- `GET  /api/student/dashboard`
- `GET/PUT /api/student/profile`
- `POST /api/student/resume` (file upload)
- `GET  /api/student/drives?q=&branch=&min_package=&eligible_only=true`
- `POST /api/student/drives/<id>/apply`
- `GET  /api/student/applications`
- `POST /api/student/export` → returns `task_id`
- `GET  /api/student/export/<task_id>` → status / download link

---

## 6. BUSINESS RULES (non-negotiable logic)

1. A company **cannot** create a drive until `approval_status == approved`. Reject with `403`.
2. A drive is invisible to students until `status == approved`.
3. **Duplicate applications are impossible** — enforced by unique constraint AND checked in the endpoint. Return `409`.
4. **Eligibility is validated server-side before an application is accepted**: student CGPA ≥ `min_cgpa`, branch ∈ `eligible_branches`, graduation year matches `eligible_year`, and `today <= application_deadline`. Failing any → `400` with the specific reason.
5. Blacklisted or deactivated users cannot log in or perform any action.
6. When an application status becomes `selected`, set the student's `placement_status` to `placed`.
7. Applications close automatically once the deadline passes (drive status → `closed`).
8. Placement history is never deleted — status changes only.

---

## 7. BACKGROUND JOBS (Celery + Redis)

### 7.1 Scheduled — Daily reminders (Celery Beat, fixed time e.g. 18:00)
Find students with drives whose `application_deadline` falls within the next N days and to which the student has **not** applied (and is eligible). Send a reminder via **Google Chat webhook / SMTP mail / SMS** — pick one, use MailHog or a local SMTP debug server for the demo.

### 7.2 Scheduled — Monthly activity report (1st of every month)
Generate an **HTML** (optionally PDF) report for the admin and email it. Must include: drives conducted in the month, applications received, students shortlisted, students selected, top recruiting companies, branch-wise placement summary.

### 7.3 User-triggered async — Export applications as CSV
Triggered from the student dashboard. Produces a CSV with: `Student ID, Company Name, Drive Title, Job Title, Application Status, Application Date, Last Updated`. Must run **asynchronously** (return a task id immediately, poll for completion) and **alert the user when done** (in-app notification or email). A synchronous download is not acceptable.

---

## 8. CACHING (Redis)

- Cache read-heavy, low-volatility endpoints: approved drive listings, admin dashboard counts, admin stats aggregates.
- **Every cached key must have an explicit TTL** (e.g. 60–300s). No unbounded keys.
- **Invalidate on write**: approving a drive, approving a company, creating a drive, or submitting an application must bust the relevant keys.
- Do not cache per-user private data under a shared key. Namespace keys: `drives:approved`, `admin:stats`, `student:<id>:apps`.
- Be able to demonstrate the performance difference (cold vs warm) during viva.

---

## 9. FRONTEND REQUIREMENTS

- Single Vue app mounted on the Jinja-served `index.html`. Client-side routing via Vue Router (CDN).
- Bootstrap 5 for layout, responsive on mobile and desktop.
- Three distinct dashboards driven by the logged-in role.
- **HTML5 + JS form validation on every form** (email format, required, CGPA range 0–10, deadline not in the past, password length) — **in addition to** backend validation.
- Show meaningful error messages returned by the API; never a silent failure.
- Auth token/session stored and attached to every request; unauthenticated users are redirected to login.
- Charts (Chart.js) on admin dashboard for placement statistics — optional but recommended.

---

## 10. OPTIONAL FEATURES (implement only after everything above works)

Pick at most **two**: PDF monthly report, ATS-style resume keyword checker, dummy offer-letter generator, PWA "add to desktop", advanced search filters. Do not sacrifice core requirements for these.

---

## 11. CODE DELIVERABLES CHECKLIST

This is a **code-only** scope. Do not generate reports, slide decks, video scripts, or submission paperwork.

- [ ] Code zipped as `project_name_2XfXXXXXX.zip`, unzipping to the root folder shown in §2.
- [ ] `docker compose up --build` brings up web, redis, worker, beat, and mail — no extra steps.
- [ ] `backend/requirements.txt` with pinned versions, containing **only** allowed libraries.
- [ ] `README.md` with: Docker run command, non-Docker fallback steps, default admin credentials, service ports, and how to trigger each Celery job manually for demo purposes.
- [ ] `.env.example` committed; real `.env` gitignored.
- [ ] DB auto-creates and seeds on first startup; **no `.db` file shipped**.
- [ ] No `venv/`, `__pycache__/`, `node_modules/`, `.git/`, or build artifacts in the zip.
- [ ] A plain-text list of all tables and their relationships in `README.md` (so an ER diagram can be drawn from it later — do not attempt to draw the diagram).

---

## 12. AGENT WORKING RULES

0. **Scope is code and code only.** Do not produce the project report, ER diagram image, presentation, or video material — the author handles all of that. If asked to "prepare for submission", that means cleaning the repo, not writing documents.
1. **Build in this order:** Docker Compose skeleton (web + redis + worker + beat + mail, all starting cleanly) → models + programmatic DB creation + admin seed → auth & RBAC → admin endpoints → company endpoints → student endpoints → Vue UI → caching → Celery jobs → optional features.
2. After each phase, `docker compose up --build` must **run without errors**. No broken intermediate states.
3. Do not add a dependency without checking it against §1.1. If it isn't listed, **ask first**.
4. Do not invent extra roles, extra login tables, or a separate admin app.
5. Keep functions small and route files thin; business logic may live in the route module but must not be duplicated across roles.
6. Comment non-obvious logic (eligibility checks, cache invalidation, celery scheduling) — it will be questioned in viva.
7. Prefer clarity over cleverness. The author must be able to explain and **modify every line live during the viva**.
8. Never hardcode secrets in committed code; use `config.py` with sensible local defaults.
9. If a requirement in this file conflicts with the original problem statement, **flag it** rather than silently choosing.

---

## 13. ACCEPTANCE TESTS (must all pass before submission)

0. Fresh clone → `docker compose up --build` → all five services healthy, app reachable at `http://localhost:5000`, no manual steps.
1. DB and admin are created automatically on first startup; a second `docker compose up` does not duplicate the admin or lose data.
2. Admin logs in; there is exactly one admin; no admin registration route exists.
3. Company registers → cannot create a drive → admin approves → can create a drive.
4. Drive created is `pending` → invisible to students → admin approves → visible.
5. Ineligible student (low CGPA / wrong branch) is rejected with a clear reason.
6. Eligible student applies once; second attempt returns `409`.
7. Company shortlists then selects a student; student sees the updated status; student's placement status flips to `placed`.
8. Admin blacklists a student → that student can no longer log in.
9. Student triggers CSV export → receives task id → gets an alert → downloads a correct CSV.
10. Celery beat fires the daily reminder task (verify by lowering the schedule temporarily).
11. Monthly report generates valid HTML and reaches the mail catcher.
12. Cached endpoint returns identical data on second call and refreshes after the write that invalidates it.
13. UI is usable at 375px width and at desktop width.
14. Direct API call to an admin endpoint with a student session returns `403`.
15. Editing a Python or Vue file on the host is reflected in the running container without a rebuild.
16. `docker compose down` then `up` preserves data; `docker compose down -v` resets to a clean seeded state.
17. The non-Docker fallback path in `README.md` works end to end on a bare venv.