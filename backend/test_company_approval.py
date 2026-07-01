import unittest
from unittest.mock import patch

from flask_jwt_extended import create_access_token

import backend.app as app_module
from backend.models import CompanyProfile


class CompanyApprovalFlowTest(unittest.TestCase):
    def setUp(self):
        self.app = app_module.create_app(
            {
                "TESTING": True,
                "SQLALCHEMY_DATABASE_URI": "sqlite:///:memory:",
                "ADMIN_EMAIL": "admin@example.test",
                "ADMIN_PASSWORD": "AdminPassword123",
                "ADMIN_NAME": "Test Admin",
            },
            configure_jobs=False,
        )
        self.patches = [
            patch("backend.app.get_value", return_value=None),
            patch("backend.routes.auth.invalidate_admin_cache"),
            patch("backend.routes.admin.invalidate_drive_cache"),
        ]
        for cache_patch in self.patches:
            cache_patch.start()
        self.client = self.app.test_client()

    def tearDown(self):
        for cache_patch in reversed(self.patches):
            cache_patch.stop()

    def login_admin(self):
        response = self.client.post(
            "/api/login",
            json={"email": "admin@example.test", "password": "AdminPassword123"},
        )
        self.assertEqual(response.status_code, 200)
        return {"Authorization": f"Bearer {response.get_json()['access_token']}"}

    def test_company_requires_approval_for_login_and_api_access(self):
        company = {
            "company_name": "Test Company",
            "email": "testcompany@example.com",
            "password": "TestPassword123",
            "full_name": "Test Recruiter",
            "hr_contact_name": "Test Recruiter",
        }
        response = self.client.post("/api/register/company", json=company)
        self.assertEqual(response.status_code, 201)
        self.assertIn("pending admin approval", response.get_json()["message"].lower())

        with self.app.app_context():
            profile = CompanyProfile.query.filter_by(company_name="Test Company").one()
            self.assertEqual(profile.approval_status, "pending")
            company_id = profile.id
            pending_token = create_access_token(
                identity=str(profile.user_id), additional_claims={"role": "company"}
            )

        response = self.client.post(
            "/api/login",
            json={"email": company["email"], "password": company["password"]},
        )
        self.assertEqual(response.status_code, 403)
        self.assertIn("pending admin approval", response.get_json()["error"].lower())
        self.assertNotIn("access_token", response.get_json())

        response = self.client.get(
            "/api/company/dashboard",
            headers={"Authorization": f"Bearer {pending_token}"},
        )
        self.assertEqual(response.status_code, 403)
        self.assertIn("pending admin approval", response.get_json()["error"].lower())

        admin_headers = self.login_admin()
        response = self.client.get("/api/admin/companies?status=pending", headers=admin_headers)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(
            any(item["id"] == company_id for item in response.get_json()["companies"])
        )

        response = self.client.put(
            f"/api/admin/companies/{company_id}/approve", headers=admin_headers, json={}
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["company"]["approval_status"], "approved")

        response = self.client.post(
            "/api/login",
            json={"email": company["email"], "password": company["password"]},
        )
        self.assertEqual(response.status_code, 200)
        company_headers = {"Authorization": f"Bearer {response.get_json()['access_token']}"}
        self.assertEqual(
            self.client.get("/api/company/dashboard", headers=company_headers).status_code, 200
        )

        rejected = {**company, "company_name": "Rejected Company", "email": "rejected@example.com"}
        self.assertEqual(
            self.client.post("/api/register/company", json=rejected).status_code, 201
        )
        with self.app.app_context():
            rejected_id = CompanyProfile.query.filter_by(company_name="Rejected Company").one().id
        response = self.client.put(
            f"/api/admin/companies/{rejected_id}/reject",
            headers=admin_headers,
            json={"rejection_reason": "Incomplete verification"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["company"]["approval_status"], "rejected")
        response = self.client.post(
            "/api/login",
            json={"email": rejected["email"], "password": rejected["password"]},
        )
        self.assertEqual(response.status_code, 403)
        self.assertIn("rejected by the admin", response.get_json()["error"].lower())
        self.assertNotIn("access_token", response.get_json())

        self.assertEqual(
            self.client.put(
                f"/api/admin/companies/{company_id}/reject",
                headers=admin_headers,
                json={"rejection_reason": "Access withdrawn"},
            ).status_code,
            200,
        )
        response = self.client.get("/api/company/dashboard", headers=company_headers)
        self.assertEqual(response.status_code, 403)
        self.assertIn("rejected by the admin", response.get_json()["error"].lower())


if __name__ == "__main__":
    unittest.main()
