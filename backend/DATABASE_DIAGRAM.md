# Database Diagram

The application uses SQLite by default, with foreign-key enforcement enabled. The
diagram below reflects the SQLAlchemy models in `backend/models/models.py`.

```mermaid
erDiagram
    users ||--o| student_profiles : "has"
    users ||--o| company_profiles : "has"
    company_profiles ||--o{ placement_drives : "creates"
    student_profiles ||--o{ applications : "submits"
    placement_drives ||--o{ applications : "receives"
    student_profiles ||--o{ notifications : "receives"
    applications ||--o{ notifications : "generates"

    users {
        int id PK
        string email UK
        string password
        string full_name
        enum role "admin | company | student"
        boolean is_active
        boolean is_blacklisted
        datetime created_at
    }

    student_profiles {
        int id PK
        int user_id FK, UK
        string roll_number UK
        string branch
        float cgpa
        int graduation_year
        string phone "nullable"
        string resume_path "nullable"
        enum placement_status "unplaced | placed"
    }

    company_profiles {
        int id PK
        int user_id FK, UK
        string company_name
        string hr_contact_name
        string hr_phone "nullable"
        string website "nullable"
        string industry "nullable"
        text description "nullable"
        enum approval_status "pending | approved | rejected"
        text rejection_reason "nullable"
    }

    placement_drives {
        int id PK
        int company_id FK
        string job_title
        text job_description
        string location
        float package_lpa
        float min_cgpa
        text eligible_branches
        int eligible_year
        date application_deadline
        date drive_date "nullable"
        enum status "pending | approved | rejected | closed"
        datetime created_at
    }

    applications {
        int id PK
        int student_id FK
        int drive_id FK
        date application_date
        enum status "applied | shortlisted | selected | rejected"
        datetime interview_datetime "nullable"
        text remarks "nullable"
        datetime last_updated
    }

    notifications {
        int id PK
        int student_id FK
        int application_id FK
        string title
        text message
        boolean is_read
        datetime created_at
    }
```

## Relationship Rules

| Parent | Child | Cardinality | Foreign key | Notes |
| --- | --- | --- | --- | --- |
| `users` | `student_profiles` | 0..1 profile per user | `student_profiles.user_id` | One-to-one; `user_id` is unique. |
| `users` | `company_profiles` | 0..1 profile per user | `company_profiles.user_id` | One-to-one; `user_id` is unique. |
| `company_profiles` | `placement_drives` | 0..many drives per company | `placement_drives.company_id` | Deleting a company profile deletes its drives. |
| `student_profiles` | `applications` | 0..many applications per student | `applications.student_id` | Deleting a student profile deletes its applications. |
| `placement_drives` | `applications` | 0..many applications per drive | `applications.drive_id` | Deleting a drive deletes its applications. |
| `student_profiles` | `notifications` | 0..many notifications per student | `notifications.student_id` | Deleting a student profile deletes its notifications. |
| `applications` | `notifications` | 0..many notifications per application | `notifications.application_id` | No ORM cascade is declared on this relationship. |

## Additional Constraints

- `users.email` and `student_profiles.roll_number` are unique.
- A student can submit only one application per drive: `UNIQUE (applications.student_id, applications.drive_id)`.
- All foreign keys are non-nullable. SQLite foreign-key checking is enabled when a database connection is created.
- SQLAlchemy cascades delete operations from `users` to their student or company profile, then through the profile relationships listed above.
