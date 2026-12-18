"""V2 isolated authorization acceptance suite."""
import unittest
from . import test_enterprise as base

class AccessTests(unittest.TestCase):
    setUpClass=classmethod(base.EnterpriseTests.setUpClass.__func__)
    call=base.EnterpriseTests.call

    def test_delegation(self):
        secret="isolated-test-password"
        def login(i):
            self.call(i,"login",dict(email=f"{i}@example.org",password=secret))
        def assign(i,rights,version=0,expected=200):
            self.call(2,f"access/users/{i}",dict(password=secret,grants=rights,version=version),expected,"PUT")
        def create(i,code,matrix,scope=2,expected=200,password=secret):
            return self.call(i,"access/profiles",dict(password=password,config=dict(
                code=code,name=code+" role",scope=scope,matrix=matrix,department="Accounts" if i==5 else "Sales",
                branch="North")),expected)
        self.call(2,"access/departments",dict(password=secret,name="Field Services"))
        self.call(2,"organization/units",dict(branch="East",department="Field Services",team="Service desk"))
        self.assertIn("Field Services",self.call(2,"organization")["departments"])
        self.call(5,"access",expected=403)
        delegate={"Tasks":["View","Edit","Create","Assign"],"Role management":["Configure"]}
        create(2,"DENIED",delegate,password="wrong",expected=403)
        ceo=create(2,"CEO_DELEGATE",delegate)["id"]
        mgr=self.call(2,"access/profiles",dict(password=secret,config=dict(code="MGR",name="Manager config",scope=2,matrix=delegate,branch="North",department="Accounts")))["id"]
        for i,role in [(3,ceo),(5,mgr)]:
            assign(i,[dict(id=role)])
            self.call(i,"workspace",expected=401)
            login(i)
            matrix={"Tasks":["View"]}
            create(i,"SUB_"+str(i),matrix)
            create(i,"GLOBAL_"+str(i),matrix,4,403)
            create(i,"BAD_"+str(i),{"Tasks":["View","Export"]},2,403)
            self.call(i,"access/users/7",dict(password=secret,version=0,grants=[]),403,"PUT")
        assign(2,[],expected=403)
        self.assertTrue(self.call(2,"access")["changes"])
        self.assertNotIn(secret,str(self.call(2,"access")["changes"]))

    def test_fields(self):
        password="isolated-test-password"
        record=dict(title="Own",kind="Leads",stage="New",amount=138642,notes="restricted-qa",owner=7)
        rid=self.call(7,"records",record)["id"]
        self.call(6,"records",dict(kind="Tasks",owner=7,stage="Open",title="Team assignment"))
        self.call(7,"records",dict(kind="Tasks",owner=6,stage="Open",title="Denied"),403)
        cfg=dict(name="Limited",code="LIMITED",matrix={"Leads":["View","Export"]},scope=0)
        pid=self.call(2,"access/profiles",dict(password=password,config=cfg))["id"]
        for version,grant in enumerate([dict(id=pid),dict(id=pid,end="2000-01-01")]):
            self.call(2,"access/users/7",dict(password=password,version=version,grants=[grant]),verb="PUT")
            self.call(7,"login",dict(email="7@example.org",password=password))
            view=self.call(7,"workspace")
            self.assertNotIn("Tasks",view["stages"])
            self.call(7,"records/"+str(rid),dict(record,version=1),403,"PUT")
            self.call(7,"cases",expected=403)
            self.call(7,"records/"+str(rid)+"/submit",dict(version=1),403)
            if version==0:
                self.assertEqual(list(view["stages"]),["Leads"])
                self.assertNotIn("notes",view["records"][0])
                self.assertNotIn("amount",view["records"][0])
                export=self.clients[7].get("/api/v1/export/Leads")
                self.assertEqual(export.status_code,200)
                self.assertIn("Own",export.text)
                self.assertNotIn("restricted-qa",export.text)
                self.assertNotIn("138642",export.text)
                self.assertEqual(self.call(2,"access/users/7")[0]["scope"],"Own records")
            else:
                self.assertEqual(view["records"],[])
                self.call(7,"export/Leads",expected=403)
        self.call(2,"access/profiles",dict(password=password,config=cfg,version=1))
        self.call(2,"access/profiles",dict(password=password,config=cfg,version=1),409)


    def test_reversible_delete(self):
        entry=dict(kind="Tasks",title="Archive test",owner=2,stage="Open")
        rid=self.call(2,"records",entry)["id"]
        path=f"records/{rid}"
        self.call(6,path+"/archive",dict(version=1),403)
        self.call(2,path+"/archive",dict(version=1))
        self.assertNotIn(rid,[r["id"] for r in self.call(2,"workspace")["records"]])
        self.assertIn(rid,[r["id"] for r in self.call(2,"archive")])
        self.call(2,path,dict(entry,version=2),409,"PUT")
        self.call(2,path+"/restore",dict(version=2))
        self.assertIn(rid,[r["id"] for r in self.call(2,"workspace")["records"]])
