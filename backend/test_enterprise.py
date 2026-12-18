"""Run in a fresh Python process. Uses a temporary SQLite file or a new PostgreSQL test DB."""
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4
from sqlalchemy import create_engine, text
from fastapi.testclient import TestClient

class EnterpriseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp=TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        url="sqlite:///"+Path(tmp.name,"test.db").as_posix()
        if os.getenv("TEST_PG")=="1":
            secret=Path(".env").read_text().split("POSTGRES_PASSWORD=")[1].splitlines()[0]
            base=f"postgresql+pg8000://laya:{secret}@127.0.0.1:55432/"
            admin=create_engine(base+"postgres",isolation_level="AUTOCOMMIT")
            name="test_"+uuid4().hex
            with admin.connect() as conn:
                conn.execute(text("CREATE DATABASE "+name))
            def cleanup():
                with admin.connect() as conn:
                    conn.execute(text("DROP DATABASE "+name))
                admin.dispose()
            cls.addClassCleanup(cleanup)
            url=base+name
        os.environ["DATABASE_URL"]=url
        old=create_engine(url)
        pk="SERIAL PRIMARY KEY" if old.dialect.name=="postgresql" else "INTEGER PRIMARY KEY"
        with old.begin() as con:
            con.execute(text(f"CREATE TABLE employees(id {pk}, name VARCHAR NOT NULL,email VARCHAR UNIQUE NOT NULL,password VARCHAR NOT NULL,role VARCHAR NOT NULL,branch VARCHAR NOT NULL,department VARCHAR NOT NULL,team VARCHAR NOT NULL)"))
            con.execute(text("INSERT INTO employees(name,email,password,role,branch,department,team) VALUES ('Legacy','legacy@example.org','unused','Team Member','South','HR','A')"))
        old.dispose()
        import sys
        import importlib
        if "backend.main" in sys.modules:
            import backend
            for dep in ("tenancy","commercial","access","enterprise","main"):
                sys.modules.pop("backend."+dep,None)
                if hasattr(backend,dep):
                    delattr(backend,dep)
        m=importlib.import_module("backend.main")
        from . import enterprise as ex
        assert m.engine.url==create_engine(url).url
        cls.addClassCleanup(m.engine.dispose)
        m.Base.metadata.create_all(m.engine)
        cls.m=m
        cls.ex=ex
        with m.Session(m.engine) as db:
            assert db.get(m.Employee,1).name=="Legacy"
            password=m.hasher.hash("isolated-test-password")
            for i in range(2,260):
                db.add(m.Employee(name=f"Person {i}",email=f"{i}@example.org",password=password,
                      role=m.roles[(i-2)%6],branch="North" if i!=8 else "South",
                      department="Accounts" if i in [4,5] else "Sales",team="A" if i!=13 else "B"))
            db.commit()
        cls.clients={}
        for i in range(2,8):
            client=TestClient(m.app,headers={"x-laya":"web"})
            cls.addClassCleanup(client.close)
            assert client.post("/api/v1/login",json={"email":f"{i}@example.org","password":"isolated-test-password"}).status_code==200
            cls.clients[i]=client

    def call(self,i,path,data=None,expected=200,verb=None):
        res=self.clients[i].request(verb or ("GET" if data is None else "POST"),"/api/v1/"+path,json=data)
        self.assertEqual(res.status_code,expected,res.text[:250])
        return res.json()

    def test_reviewers_and_permissions(self):
        self.assertEqual(self.ex.reviewers([[1,2],[3]]),[1,2,3])
        for department in self.m.departments:
            user=self.m.Employee(role="Team Member",department=department)
            self.assertEqual(set(self.m.modules(user)),{"Tasks","Leave requests",*self.m.department_modules[department]})

    def test_01_scope(self):
        staff=lambda i:{x["id"] for x in self.call(i,"workspace")["staff"]}
        self.assertEqual(len(staff(2)),259)
        self.assertEqual(len(staff(3)),259)
        self.assertNotIn(8,staff(4))
        self.assertNotIn(7,staff(5))
        self.assertNotIn(13,staff(6))
        self.assertEqual(staff(7),{7})
        self.call(7,"organization",expected=403)
        self.call(7,"employees",dict(name="A",email="a@example.org",password="example-long",branch="HQ"),403)
        self.assertEqual(self.clients[7].post("/api/v1/logout",headers={"x-laya":""}).status_code,403)

    def test_02_workflow(self):
        data=dict(kind="Leads",title="Test",owner=7,stage="New",amount=100)
        rid=self.call(7,"records",data)["id"]
        path=f"records/{rid}"
        send=path+"/submit"
        self.call(7,send,dict(version=1),409)
        rule=dict(kind="Leads",minimum=100,maximum=200,priority=10,branch="North",department="Sales",levels=[[4,5],[3]])
        self.call(7,"policies",rule,403)
        self.call(2,"policies",dict(rule,levels=[[3],[3]]),422)
        self.call(2,"policies",rule)
        self.call(2,"policies",rule,409)
        self.call(6,send,dict(version=1),403)
        rid=self.call(7,send,dict(version=1))["id"]
        self.assertFalse(self.call(6,"reviews")["rows"])
        self.call(7,path,dict(data,version=1),409,"PUT")
        vote=lambda i,v,o="Approved",code=200:self.call(i,f"reviews/{rid}/decision",dict(version=v,outcome=o,reason="Test"),code)
        vote(7,1,code=403)
        vote(3,1,code=403)
        vote(4,1,"Returned")
        self.call(7,send,dict(version=1),409)
        self.call(7,path,dict(data,version=1,amount=200),200,"PUT")
        rid=self.call(7,send,dict(version=2))["id"]
        self.assertEqual(vote(4,1)["status"],"Pending")
        vote(5,1,code=409)
        vote(4,2,code=403)
        self.assertEqual(vote(5,2)["status"],"Pending")
        self.assertEqual(vote(3,3)["status"],"Approved")
        vote(3,3,code=409)
        self.call(7,path,dict(data,version=2),200,"PUT")
        self.assertFalse(self.call(7,"reviews")["rows"][0]["current"])
        rid=self.call(4,"records",dict(data,owner=4))["id"]
        self.call(2,"policies",dict(rule,department="Accounts"))
        self.call(4,f"records/{rid}/submit",dict(version=1),409)

    def test_03_directory(self):
        self.call(2,"organization/units",dict(branch="East",department="Operations",team="OT"))
        assignment=dict(role="Team Member",unit=["East","Operations","OT"],manager=6,admin=True,employment="Permanent")
        self.call(7,"records",dict(kind="Tasks",title="Do not move",owner=7,stage="Open"))
        self.call(2,"organization/7",assignment,409,"PUT")
        assignment["unit"]=["North","Sales","A"]
        self.call(2,"organization/7",assignment,verb="PUT")
        self.call(7,"workspace",expected=401)
        self.call(7,"login",dict(email="7@example.org",password="isolated-test-password"))
        self.assertEqual(len(self.call(7,"organization")["people"]),259)
        self.call(7,"organization/6",assignment,403,"PUT")
        self.call(2,"organization/6",dict(assignment,manager=7),422,"PUT")
        self.call(2,"organization/7",dict(assignment,active=False),verb="PUT")
        self.call(7,"login",dict(email="7@example.org",password="isolated-test-password"),401)


