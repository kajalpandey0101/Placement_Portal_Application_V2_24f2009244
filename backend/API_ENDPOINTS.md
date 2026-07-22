# API Endpoints

Protected endpoints require a JWT access token in the `Authorization: Bearer <token>` header and enforce the stated account role.

## Authentication

| Endpoint | Method | Description |
| --- | --- | --- |
| `/api/register/student` | POST | Register a student account and profile. |
| `/api/register/company` | POST | Register a company account and profile for admin approval. |
| `/api/login` | POST | Authenticate a user and generate a JWT access token. |
| `/api/logout` | POST | Revoke the current JWT access token. |
| `/api/me` | GET | Return the authenticated user and associated profile. |

## Student

| Endpoint | Method | Description |
| --- | --- | --- |
| `/api/student/dashboard` | GET | Return the student dashboard, counts, recent applications, and interviews. |
| `/api/student/profile` | GET | Fetch the authenticated student's profile. |
| `/api/student/profile` | PUT | Update the authenticated student's account or profile. |
| `/api/student/resume` | POST | Upload a PDF, DOC, or DOCX resume. |
| `/api/student/drives` | GET | List approved drives, with optional search, branch, package, and eligibility filters. |
| `/api/student/drives/{drive_id}/apply` | POST | Submit an application to an eligible approved drive. |
| `/api/student/applications` | GET | List the authenticated student's applications. |
| `/api/student/notifications` | GET | Fetch notifications and the unread notification count. |
| `/api/student/notifications/{notification_id}/read` | PUT | Mark one notification as read. |
| `/api/student/notifications/read-all` | PUT | Mark all notifications as read. |
| `/api/student/export` | POST | Start an asynchronous export of the student's applications. |
| `/api/student/export/{task_id}` | GET | Check export status or download the completed application export. |

## Company

| Endpoint | Method | Description |
| --- | --- | --- |
| `/api/company/dashboard` | GET | Return the company dashboard, drives, and application counts. |
| `/api/company/profile` | GET | Fetch the authenticated company's profile. |
| `/api/company/profile` | PUT | Update the authenticated company's account or profile. |
| `/api/company/drives` | POST | Create a placement drive for administrator approval. |
| `/api/company/drives/{drive_id}` | GET | Fetch one company-owned placement drive. |
| `/api/company/drives/{drive_id}` | PUT | Update a company-owned drive and resubmit it for approval. |
| `/api/company/drives/{drive_id}` | DELETE | Delete a company-owned drive with no applications. |
| `/api/company/drives/{drive_id}/applications` | GET | List applications received for a company-owned drive. |
| `/api/company/applications/{application_id}/resume` | GET | View the resume of an applicant for a company-owned drive. |
| `/api/company/applications/{application_id}/status` | PUT | Update an application status and create a student notification. |
| `/api/company/export` | POST | Start an asynchronous export of company applicants. |
| `/api/company/export/{task_id}` | GET | Check export status or download the completed applicant export. |

## Administration

| Endpoint | Method | Description |
| --- | --- | --- |
| `/api/admin/dashboard` | GET | Return aggregate student, company, drive, application, and selection counts. |
| `/api/admin/companies` | GET | List companies with optional status and text-search filters. |
| `/api/admin/companies/{company_id}/approve` | PUT | Approve a company account. |
| `/api/admin/companies/{company_id}/reject` | PUT | Reject a company account with a reason. |
| `/api/admin/students` | GET | List students with optional search, branch, and placement-status filters. |
| `/api/admin/drives` | GET | List placement drives with an optional status filter. |
| `/api/admin/drives/{drive_id}/approve` | PUT | Approve a placement drive from an approved company. |
| `/api/admin/drives/{drive_id}/reject` | PUT | Reject a placement drive. |
| `/api/admin/users/{user_id}/toggle-active` | PUT | Toggle the active status of a non-admin user. |
| `/api/admin/users/{user_id}/blacklist` | PUT | Toggle or set the blacklist status of a non-admin user. |
| `/api/admin/applications` | GET | List all applications with student and drive information. |
| `/api/admin/stats` | GET | Return aggregated application, drive, placement, and monthly statistics. |
