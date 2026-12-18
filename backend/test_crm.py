import os
import unittest
from tempfile import TemporaryDirectory
from pathlib import Path
from fastapi.testclient import TestClient


class CRMTest(unittest.TestCase):
    def test_workspace(self):
        with TemporaryDirectory() as folder:
            os.environ["DATABASE_URL"] = "sqlite:///" + Path(folder, "test.db").as_posix()
            from backend.main import app, engine
            self.assertEqual(engine.dialect.name, "sqlite")
            try:
                with TestClient(app, headers={"x-laya": "web"}) as client:
                    self.exercise(client)
            finally:
                engine.dispose()

    def exercise(self, client):
        prefix = "/api/v1/"
        def post(path, data):
            return client.post(prefix + path, json=data)
        def workspace():
            return client.get(prefix + "workspace")

        admin = dict(email="md@example.org", password="test-pass-1234", name="Director", branch="HQ")
        self.assertEqual(workspace().status_code, 401)
        short = post("setup", dict(admin, password="x"*11))
        self.assertEqual(short.status_code, 422)
        self.assertEqual(short.json()["detail"], "Use at least 12 characters for your password.")
        admin["password"] = "x"*12
        self.assertEqual(post("setup", admin).json()["role"], "MD")
        self.assertEqual(post("setup", admin).status_code, 409)
        member = dict(admin, name="Member", email="member@example.org")
        owner = post("employees", member).json()["id"]
        entry = dict(kind="Leads", title="Trial", owner=owner, stage="New")
        rid = post("records", entry).json()["id"]
        self.assertTrue(workspace().json()["audit"])
        post("logout", {})
        self.assertEqual(workspace().status_code, 401)
        self.assertEqual(post("login", member).status_code, 200)
        data = workspace().json()
        self.assertEqual(len(data["staff"]), 1)
        self.assertNotIn("audit", data)
        self.assertNotIn("Receivables", data["stages"])
        self.assertEqual(post("employees", admin).status_code, 403)
        self.assertEqual(post("records", dict(entry, owner=1)).status_code, 403)
        entry.update(stage="Qualified", version=data["records"][0]["version"])
        url = prefix + f"records/{rid}"
        self.assertEqual(client.put(url, json=entry).status_code, 200)
        self.assertEqual(client.put(url, json=entry).status_code, 409)
        self.assertEqual(workspace().json()["records"][0]["stage"], "Qualified")
