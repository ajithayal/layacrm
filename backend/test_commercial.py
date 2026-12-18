from . import test_enterprise as base
import unittest
from fastapi.testclient import TestClient

class Lifecycle(unittest.TestCase):
    setUpClass=classmethod(base.EnterpriseTests.setUpClass.__func__)
    call=base.EnterpriseTests.call

    def test_case(self):
        from .commercial import steps
        m=self.m
        with m.Session(m.engine) as db:
            for i,dept in enumerate(["Support","Purchase","Store","Operations"],start=20):
                db.get(m.Employee,i).department=dept
                db.get(m.Employee,i).role="Team Member"
            db.commit()
        for i in range(20,24):
            c=TestClient(m.app,headers={"x-laya":"web"})
            self.clients[i]=c
            self.addCleanup(c.close)
            self.call(i,"login",dict(email=f"{i}@example.org",password="isolated-test-password"))
        people={"Sales":7,"Accounts":5,"Store":22,"Support":20,"Purchase":21,"Operations":23}
        due="2099-01-01"
        cust=self.call(7,"records",dict(title="Client",kind="Customers",owner=7,stage="Active"))["id"]
        cid=self.call(7,"cases",dict(customer=cust,title="Server",due=due))["id"]
        self.assertFalse(self.call(6,"cases")["cases"])
        for key,amount in [("Commercial quotation",100),("Commercial purchase",80)]:
            self.call(2,"policies",dict(kind=key,levels=[[3]],priority=1,minimum=amount,maximum=amount))
        path=f"cases/{cid}/advance"
        version=1
        for index,(action,dept,fields) in enumerate(steps):
            actor=people[dept]
            c=self.call(actor,"cases")["cases"][0]
            self.assertEqual(c["recovery"],[])
            self.assertTrue(c["mine"],action)
            self.assertEqual(c["step"],index)
            recipient=people[steps[index+1][1]] if index+1<len(steps) else actor
            details={k:("Test" if t=="text" else due if t=="date" else 2 if t=="number" else 100) for k,t in fields.items()}
            if index==2:details["Items"]=[dict(name="Server",value=2,detail="Test",selected=False)]
            if index==4:details["Offers"]=[dict(name="A",value=80,detail="Test",selected=True),dict(name="B",value=90,detail="Test",selected=False)]
            payload=dict(data=details,version=version,recipient=recipient,due=due)
            if index==0:
                self.call(6,path,payload,403)
                self.call(7,path,dict(payload,recipient=7),422)
                self.call(7,"records/"+str(c["lead"]),dict(owner=7,title="Bypass",kind="Leads",stage="Won",version=1),409,"PUT")
            if index in [6,8]:
                self.call(actor,path,payload,409)
                rid=self.call(actor,"records/"+str(c["lead"])+"/submit",dict(version=c["leadVersion"]))["id"]
                self.call(3,f"reviews/{rid}/decision",dict(version=1,outcome="Approved",reason="Reviewed"))
            if index==6:self.call(actor,path,dict(payload,data={**details,"PO amount":101}),409)
            if index in [11,16]:
                key="Dispatched units" if index==11 else "Collected"
                ref=next(iter(details))
                partial=dict(payload,data={**details,key:details[key]//2,ref:"first"})
                self.assertEqual(self.call(actor,path,partial)["step"],index)
                self.call(actor,path,partial,409)
                version+=1
                payload["version"]=version
                self.call(actor,path,payload,409)
                details[key]//=2
            self.assertEqual(self.call(actor,path,payload)["step"],index+1,action)
            version+=1
        final=self.call(7,"cases")["cases"][0]
        self.assertEqual(len(final["events"]),22)
        self.assertFalse(final["mine"])
        self.assertTrue(self.call(2,"cases")["cases"][0]["events"][5]["data"])
        self.assertFalse(self.call(20,"cases")["cases"][0]["events"][5]["data"])

