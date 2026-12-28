"""Run in a fresh interpreter with local Docker Postgres. No access to the live workspace."""
import json,unittest,secrets,os,base64,uuid
from pathlib import Path
from sqlalchemy import create_engine,text
from fastapi.testclient import TestClient

class Tenants(unittest.TestCase):
    def test_boundaries(self):
        pwd=Path(".env").read_text().split("POSTGRES_PASSWORD=")[1].splitlines()[0]
        url=f"postgresql+pg8000://laya:{pwd}@127.0.0.1:{os.getenv('QA_PG_PORT',os.getenv('CRM_DB_PORT','15432'))}/"
        engine=create_engine(url+"postgres",isolation_level="AUTOCOMMIT")
        dbname="qa_t_"+uuid.uuid4().hex
        with engine.connect() as c:c.execute(text("create database "+dbname))
        def cleanup():
            with engine.connect() as c:c.execute(text("drop database "+dbname))
        self.addCleanup(cleanup)
        key=secrets.token_urlsafe()
        os.environ.update(DATABASE_URL=url+dbname,CRM_TENANCY="1",CRM_BOOTSTRAP=key)
        os.environ.pop("CRM_SMTP",None)
        from . import main as m
        assert m.engine.url.database==dbname
        from .queue_checks import check_delivery, check_worker
        check_delivery(self)
        self.addCleanup(m.engine.dispose)
        def client():
            return TestClient(m.app,headers={"x-laya":"web"})
        def call(c,path,data=None,code=200,method=None):
            r=c.request(method or ("GET" if data is None else "POST"),"/api/v1/"+path,json=data)
            self.assertEqual(r.status_code,code,path+str(r.text[:160]) if r.status_code!=code else path)
            return r.json()
        admin=client()
        cred=dict(email="ops@example.org",password="isolated-pass-123")
        call(admin,"platform/bootstrap",dict(cred,key="bad"),403)
        call(admin,"platform/bootstrap",dict(cred,key=key))
        call(admin,"platform/bootstrap",dict(cred,key=key),410)
        call(admin,"platform/login",cred)
        alias=client()
        call(alias,"platform/login",dict(cred,email=" Admin "))
        call(alias,"workspace",code=401)
        call(alias,"platform/logout",{})
        call(client(),"platform/bootstrap",dict(cred,email="admin",key=key),422)
        call(admin,"workspace",code=401)
        owners=[];directors=[]
        for k in ["one","two"]:
            x=client()
            info=call(admin,"platform/invite",{"name":k})
            self.assertNotIn("token",info)
            with m.Session(m.engine) as db:
                encrypted=db.execute(text("select payload from laya_control.outbox where dedup=:d"),dict(d="registration/"+info["request"])).scalar_one()
                message=json.loads(m.tenancy.delivery.unseal(encrypted))
                self.assertEqual(message["to"],m.tenancy.delivery.SENDER)
                ticket={"token":message["body"].split()[-1]}
            opts=call(x,"registration/open",dict(ticket,name=k))
            cfg=dict(**ticket,profile=dict(legal=k,display=k,slug=k,code=k,first="Admin",last="Test",username="qa",branch="HQ",department="Sales",primary="#ed1f07"),business={},branches=[dict(name="HQ",code="HQ")],departments=opts["departments"],modules=opts["modules"],step=7)
            call(x,"registration/draft",cfg)
            self.assertEqual(call(x,"registration/open",dict(ticket,name=k))["draft"]["profile"]["slug"],k)
            data=dict(**cfg,password=cred["password"],confirmation=True,files=[base64.b64encode(b"%PDF-test").decode()])
            if k=="two":
                for field in ("slug","code"):
                    call(x,"registration/launch",dict(data,profile={**cfg["profile"],field:"one"}),409)
            call(x,"registration/launch",dict(data,files=["bad"]),422)
            self.assertEqual(len(call(admin,"platform")["companies"]),len(owners))
            self.assertEqual(call(x,"registration/launch",data),call(x,"registration/launch",data))
            self.assertEqual(call(x,"branding/"+k)["display"],k)
            call(x,"company-login",dict(cred,workspace=k,email=m.tenancy.delivery.SENDER))
            owners.append(x)
            a=call(x,"workspace")
            self.assertEqual(a["user"]["role"],"Company CRM Administrator")
            self.assertEqual(a["records"],[])
            call(x,"reviews",code=403)
            md=dict(name="Director",branch="HQ",department="Sales",role="MD",password="isolated-md-123",email="md@example.org")
            call(x,"employees",md)
            d=client()
            call(d,"company-login",dict(email=md["email"],password=md["password"],workspace=k))
            directors.append(d)
            owner=call(d,"workspace")["user"]["id"]
            call(d,"records",dict(kind="Tasks",title="private-"+k,owner=owner,stage="Open"))
        a,b=directors
        # Policy, sender credentials and preferences are tenant-local and independent.
        prefs=call(owners[0],"governance")["policy"]
        self.assertFalse(prefs["purge"])
        call(a,"governance",code=403)
        call(a,"governance/service",dict(connect=True),403)
        call(owners[0],"governance/service",dict(connect=True),409)
        call(owners[0],"governance",dict(prefs,onboarding=True),method="PUT")
        call(owners[0],"governance",prefs,409,"PUT")
        self.assertFalse(call(owners[1],"governance")["policy"]["onboarding"])
        call(a,"work-mail",dict(action="preferences",notifications=False))
        self.assertFalse(call(a,"work-mail")["profile"]["notifications"])
        self.assertTrue(call(b,"work-mail")["profile"]["notifications"])
        call(a,"work-mail",dict(action="simulate",email=md["email"],provider="Gmail"),403)
        call(a,"work-mail/connect",dict(email=md["email"],provider="Gmail"),403)
        self.assertNotIn("email",call(a,"work-mail")["profile"])
        self.assertEqual(call(a,"workspace")["user"]["email"],md["email"])
        self.assertEqual(call(owners[1],"governance")["mail"],[])
        from . import hardware
        self.assertTrue(hardware.credential_field("private_key","Private key"))
        self.assertTrue(hardware.credential_field("custom","API Key"))
        self.assertFalse(hardware.credential_field("vlan","Network VLAN"))
        record=call(a,"workspace")["records"][0]
        self.assertEqual(len(call(b,"workspace")["records"]),1)
        self.assertNotIn("private-one",b.get("/api/v1/export/Tasks").text)
        call(b,"records/"+str(record["id"]),dict(kind="Tasks",title="denied",stage="Open",owner=call(b,"workspace")["user"]["id"],version=1),404,"PUT")
        # The second tenant also has an MD with the module, but no access to this device.
        asset=call(a,"records",dict(kind="IT assets",title="Tenant one device",stage="In stock",
                   owner=call(a,"workspace")["user"]["id"],asset=dict(mode="Device",tag="QA-BOUNDARY",type="Laptop",group="HQ")))
        layout = "assets/inventory-columns"
        picked = ["tag", "title", "purchaseDate"]
        call(a,layout,dict(columns=picked),method="PUT")
        call(a,layout,dict(columns=["tag","tag"]),422,"PUT")
        self.assertEqual(call(a,"workspace")["assetWorkspace"]["columns"],picked)
        self.assertEqual(call(b,"workspace")["assetWorkspace"]["columns"],[])
        call(a,layout,dict(columns=[]),method="PUT")
        self.assertEqual(call(a,"workspace")["assetWorkspace"]["columns"],[])
        path="assets/"+str(asset["id"])
        work=dict(kind="audit",state="Verified",description="Tenant one inspection",version=0)
        self.assertEqual(call(a,path+"/repairs"),[])
        call(b,path+"/repairs",code=404)
        from unittest.mock import patch
        with patch.dict(os.environ, CRM_SIGNIN_WORKSPACE="one"):
            self.assertEqual(call(a,path+"/repairs"),[])
        with patch.dict(os.environ, CRM_SIGNIN_WORKSPACE="two"):
            call(a,path+"/repairs",code=404)
        call(a,path+"/work",work)
        call(b,path+"/work",work,404)
        snapshot=call(a,path+"/work",dict(kind="backup",state="Saved",version=0,
                       description="QA version",snapshot="test setting"))
        call(b,path+"/backups/"+snapshot["id"],code=404)
        self.assertNotIn("Tenant one inspection",json.dumps(call(b,"workspace")))
        self.assertIn("Tenant one inspection",json.dumps(call(a,"workspace")))
        # Dedicated IT access must stay inside the licensed tenant and record kind.
        managers=[]
        for slug,company in zip(("one","two"),owners):
            info=dict(md,role="Team Member",name="Inventory",email="assets@example.org",
                      password=secrets.token_urlsafe(24))
            call(company,"employees",info)
            with m.Session(m.engine) as db:
                tid=m.tenancy.sql(db,"select id from laya_control.tenants where slug=:s",s=slug).scalar_one()
                m.tenancy.enter(db,tid)
                m.tenancy.sql(db,"update employees set role='Asset Manager' where email=:e",e=info["email"])
                db.commit()
            manager=client()
            call(manager,"company-login",dict(email=info["email"],password=info["password"],workspace=slug))
            managers.append(manager)
        local,other=managers
        # Only disposable users. A password change must revoke a parallel session.
        parallel=client()
        call(parallel,"company-login",dict(email=info["email"],password=info["password"],workspace=slug))
        replacement=secrets.token_urlsafe(24)
        change=dict(replacement=replacement,confirm=replacement)
        call(other,"me/password",dict(change,confirm=info["password"]),422)
        call(other,"me/password",dict(change,employee=1),422)
        call(other,"me/password",change)
        call(parallel,"workspace",code=401)
        call(client(),"company-login",dict(email=info["email"],password=replacement,workspace=slug))
        cfg=call(local,"assets/config")["settings"]
        call(local,"assets/config",dict(cfg,qrFields=["password"]),422,"PUT")
        saved=call(local,"assets/config",dict(cfg,qrFields=["type","model"]),200,"PUT")
        self.assertEqual(saved["qrFields"],["type","model"])
        self.assertNotEqual(call(other,"assets/config")["settings"].get("qrFields"),saved["qrFields"])
        inventory=call(local,"workspace")
        self.assertEqual(inventory["user"]["role"],"Asset Manager")
        device=next(r for r in inventory["records"] if r["id"]==asset["id"])
        self.assertTrue({"Delete","Restore"}.issubset(device["actions"]))
        lookup=dict(method="Keyboard / USB",value="QA-BOUNDARY")
        self.assertEqual(call(local,"me/asset-scan",lookup)["fields"]["tag"],lookup["value"])
        call(other,"me/asset-scan",lookup,404)
        label=dict(design="Proof",width=50,height=25,qr=20,ink="#000000",bg="#ffffff",font="Arial",size=2,
            border="none",visible=["tag"],positions={"qr":[1,1],"tag":[23,5]},scanFields=["title"])
        cfg=call(local,"assets/config",dict(saved,templates={"Proof":label}),200,"PUT")
        self.assertEqual(cfg["templates"]["Proof"]["revision"],1)
        if not device.get("assetKey"):
            req=dict(ids=[device["id"]])
            prepared=call(local,"assets/identify",req)
            self.assertEqual(len(prepared),1)
            req.update(confirm=True,versions={str(device["id"]):device["version"]})
            call(local,"assets/identify",req)
            device=next(r for r in call(local,"workspace")["records"] if r["id"]==asset["id"])
        self.assertTrue(device["assetKey"])
        queued=call(local,"assets/qr/generate",dict(ids=[device["id"]],confirm=True,
                    versions={str(device["id"]):device["version"]}))
        path_job="assets/qr/generate/"+queued["id"]
        self.assertEqual(call(local,path_job)["status"],"Complete")
        call(other,path_job,code=404)
        self.assertEqual(call(local,"assets/identify",dict(ids=[device["id"]])),[])
        with self.subTest("QR assignment and token lifecycle"):
            job=dict(action="Assign",template="Proof",version=cfg["version"],records={str(device["id"]):device["version"]})
            call(local,"assets/qr/assign",job)
            call(local,"assets/qr/assign",job,409)
            scan=dict(lookup,value="#scan/"+device["assetKey"])
            self.assertEqual(set(call(local,"me/asset-scan",scan)["fields"]),{"tag","title"})
            device["version"]+=1
            call(local,"assets/qr/assign",dict(job,action="Rotate",records={str(device["id"]):device["version"]}))
            call(local,"me/asset-scan",scan,404)
            device["version"]+=1
            rotated=next(r for r in call(local,"workspace")["records"] if r["id"]==asset["id"])
            self.assertEqual(rotated["assetKey"],device["assetKey"])
            scan["value"]="#scan/"+rotated["qrToken"]
            call(local,"me/asset-scan",scan)
            call(local,"assets/qr/assign",dict(job,action="Revoke",records={str(device["id"]):device["version"]}))
            call(local,"me/asset-scan",scan,404)
            device["version"]+=1
        item=f"records/{device['id']}/"
        task=f"records/{record['id']}/"
        version=device["version"]
        call(local,task+"archive",dict(version=record["version"]),403)
        selected=dict(id=device["id"],version=version)
        report=dict(ids=[device["id"]],view="report")
        call(other,"assets/reports/export",report,403)
        call(local,"assets/reports/export",dict(report,ids=[record["id"]]),403)
        for excel in (True,False):
            export=local.post("/api/v1/assets/reports/export",json=dict(report,excel=excel))
            self.assertEqual(export.status_code,200)
            if excel:
                from io import BytesIO
                from openpyxl import load_workbook
                book=load_workbook(BytesIO(export.content))
                self.assertEqual(book.active.title,"Dashboard")
                self.assertEqual(len(book.active._charts),2)
                self.assertEqual(book["Asset register"]["A2"].value,"QA-BOUNDARY")
                self.assertEqual(book["Summary"]["B2"].value,1)
            else:
                self.assertIn("QA-BOUNDARY",export.text)
        bulk="assets/bulk/archive"
        call(other,bulk,dict(records=[selected]),403)
        call(local,bulk,dict(records=[selected,selected]),422)
        call(local,bulk,dict(records=[selected,dict(id=record["id"],version=record["version"])]),403)
        call(local,bulk,dict(records=[selected,dict(id=99999999,version=1)]),403)
        self.assertEqual(call(local,"archive"),[])
        call(a,task+"archive",dict(version=record["version"]))
        call(other,item+"archive",dict(version=version),403)
        self.assertEqual(call(local,bulk,dict(records=[selected]))["archived"],1)
        self.assertEqual([r["id"] for r in call(local,"archive")],[device["id"]])
        self.assertEqual(call(other,"archive"),[])
        call(local,task+"restore",dict(version=record["version"]+1),403)
        call(other,item+"restore",dict(version=version+1),403)
        call(local,item+"restore",dict(version=version),409)
        call(local,item+"restore",dict(version=version+1))
        self.assertEqual(call(local,"archive"),[])
        self.assertIn("Tenant one inspection",json.dumps(call(local,"workspace")))
        call(a,task+"restore",dict(version=record["version"]+1))
        # Hardware configuration survives a new application process and stays tenant scoped.
        import subprocess, sys
        route="assets/hardware/"
        config=call(local,route+"schema")["config"]
        config["fields"].append(dict(key="qa_rack",label="Rack code",category="Server",required=True))
        saved_config=call(local,route+"schema",config,method="PUT")
        call(local,route+"schema",config,409,"PUT")
        self.assertNotIn("qa_rack",json.dumps(call(other,route+"schema")))
        server=dict(kind="IT assets",title="QA hardware",stage="In stock",owner=inventory["user"]["id"],
                    asset=dict(type="Server",group="HQ",tag="QA-HW"),hardware=dict(
                        version=saved_config["version"],values={},parts=[{
                            "id":str(uuid.uuid4()),"Component Type":"NVMe SSD","Component Status":"Installed",
                            "Serial Number":"HW-SSD-01","Capacity":"2","Capacity Unit":"TB"}]))
        call(local,"records",server,422)
        server["hardware"]["values"]["qa_rack"]="R12"
        parent=call(local,"records",server)["id"]
        self.assertNotIn("HW-SSD-01",json.dumps(call(other,route+"reports")))
        self.assertEqual(call(local,route+"reports")["rows"][0]["Serial Number"],"HW-SSD-01")
        report_row=next(r for r in call(local,route+"reports?index=14")["rows"] if r["Asset ID"]==str(parent))
        self.assertEqual(report_row["Raw storage (GB)"],2048)
        with m.Session(m.engine) as db:
            tid=m.tenancy.sql(db,"select id from laya_control.tenants where slug='one'").scalar_one()
        subprocess.run([sys.executable,"-c","""
import sys
from backend import main as m
assert m.engine.url.database==sys.argv[1] and sys.argv[1].startswith('qa_t_')
with m.Session(m.engine) as db:
    m.tenancy.enter(db,sys.argv[2])
    assert m.hardware.schema(db)['fields'][-1]['key']=='qa_rack'
    row=m.tenancy.sql(db,"select components,custom_fields from asset_register where asset_id=:r",r=int(sys.argv[3])).one()
    assert row.components[0]['Serial Number']=='HW-SSD-01'
    assert row.custom_fields['values']['qa_rack']=='R12'
""",dbname,str(tid),str(parent)],check=True,timeout=90)
        cfg=call(owners[0],"company")
        file=cfg["documents"][0]["id"]
        call(owners[1],"company/files/"+str(file),code=404)
        v=cfg["config"]
        call(owners[0],"company",dict(profile=v["profile"],business={},modules=[],revision=1),method="PUT")
        more=dict(profile=v["profile"],business={},modules=[],revision=2,department="Quality",branch={"name":"West","code":"WEST"})
        call(owners[0],"company",more,method="PUT")
        call(owners[0],"company",more,409,"PUT")
        self.assertIn(["West","Quality","General"],call(owners[0],"organization")["units"])
        self.assertNotIn("Quality",call(owners[1],"organization")["departments"])
        call(client(),"company-login",dict(cred,email="qa",workspace="one"))
        self.assertFalse(call(a,"workspace")["records"])
        call(a,"export/Tasks",code=403)
        # Account edits are confined to the signed-in company and cannot assign privileges.
        admin_one = owners[0]
        account = call(admin_one, "employees", dict(md, role="Team Member", email="staff@example.org"))
        def staff_entry():
            return next(p for p in call(admin_one, "workspace")["staff"] if p["id"] == account["id"])
        staff = staff_entry()
        self.assertNotIn("password",staff)
        self.assertNotIn("accountVersion",call(a, "workspace")["staff"][0])
        update = dict(id=staff["id"], version=staff["accountVersion"], password=cred["password"])
        info = dict(name="Service user", email="work@example.org", username="staff.user")
        edit = dict(update, info=info)
        call(a,"employees",edit,403,"PUT")
        call(owners[1],"employees",edit,404,"PUT")
        call(admin_one,"employees",dict(edit,password="invalid"),403,"PUT")
        call(admin_one,"employees",dict(edit,role="MD"),422,"PUT")
        call(admin_one,"employees",dict(update,info=dict(info,email=md["email"])),409,"PUT")
        call(admin_one,"employees",dict(update,info=dict(info,username="QA")),409,"PUT")
        call(admin_one,"employees",edit,method="PUT")
        call(admin_one,"employees",edit,409,"PUT")
        current_staff=staff_entry()
        for k,v in info.items():
            self.assertEqual(current_staff[k],v)
        employee=client()
        login=dict(workspace="one",email="staff.user",password=md["password"])
        call(employee,"company-login",login)
        update["version"]=current_staff["accountVersion"]
        temp=secrets.token_urlsafe(24)
        call(employee,"employees",dict(update,newPassword=temp),403,"PUT")
        call(admin_one,"employees",dict(update,newPassword="short"),422,"PUT")
        call(admin_one,"employees",dict(update,newPassword=temp),method="PUT")
        call(employee,"workspace",code=401)
        call(employee,"company-login",login,403)
        self.assertTrue(call(employee,"company-login",dict(login,password=temp))["passwordChangeRequired"])
        call(employee,"workspace",code=401)
        changed=secrets.token_urlsafe(24)
        call(employee,"company-login",dict(login,password=temp,newPassword=changed))
        self.assertEqual(call(employee,"workspace")["user"]["id"],staff["id"])
        call(client(),"company-login",dict(login,email=info["email"],password=changed))
        self.assertNotIn(temp,json.dumps(call(admin_one,"workspace")))

        # Exercise the same profile, reset and recovery API as the administrator directory.
        from io import BytesIO
        from PIL import Image
        from unittest.mock import patch
        def change(expected=200, **values):
            params = dict(update, version=staff_entry()["accountVersion"], **values)
            return call(admin_one, "employees", params, expected, "PUT")
        owner = next(p for p in call(admin_one, "workspace")["staff"] if p["role"] == m.tenancy.ADMIN)
        for protected in (owner, next(p for p in call(admin_one, "workspace")["staff"] if p["role"] == "MD")):
            self.assertFalse(protected["canDelete"])
            call(admin_one,"employees",dict(update,id=protected["id"],version=protected["accountVersion"],
                                            action="delete"),403,"PUT")
        change(422,info=dict(info,photo=base64.b64encode(b"invalid").decode()))
        image=BytesIO()
        Image.new("RGB",(20,20),"blue").save(image,"PNG")
        profile=dict(info,staffNumber="QA-09",workPhone="+91 12345 67890")
        change(info=dict(profile,photo=base64.b64encode(image.getvalue()).decode()))
        photo=staff_entry()["photoId"]
        path="employee-photo/"+photo
        self.assertEqual(call(employee,"workspace")["user"]["staffNumber"],profile["staffNumber"])
        for viewer in (admin_one,employee):
            image_response=viewer.get("/api/v1/"+path)
            self.assertEqual(image_response.status_code,200)
            self.assertEqual(Image.open(BytesIO(image_response.content)).format,"JPEG")
        for outsider in (owners[1],a):
            call(outsider,path,code=404)
        change(409,info=dict(profile,photo=""))
        change(info=dict(profile,photo="",photoId=photo))
        call(employee,path,code=404)
        with patch.object(m.tenancy.delivery,"enabled",return_value=False):
            change(409,action="email")
        with patch.object(m.tenancy.delivery,"enabled",return_value=True):
            change(action="email")
        with m.engine.connect() as c:
            queued=c.scalar(text("select payload from laya_control.outbox where kind='Reset' and state='Queued'"))
        message=json.loads(m.tenancy.delivery.unseal(queued))
        self.assertEqual(message["to"],info["email"])
        token=message["link"].split("#reset/")[1]
        reset_client=client()
        self.assertEqual(call(reset_client,"activation/validate",dict(token=token))["purpose"],"Reset")
        new_secret=secrets.token_urlsafe(24)
        call(reset_client,"activation/activate",dict(token=token,code="one",password=new_secret,
                                                     confirm=new_secret,accept=True))
        call(reset_client,"activation/validate",dict(token=token),410)
        call(employee,"workspace",code=401)
        self.assertTrue(call(employee,"company-login",dict(login,password=new_secret))["ok"])
        change(newPassword=secrets.token_urlsafe(24),passwordMode="temporary")
        permanent=secrets.token_urlsafe(24)
        self.assertFalse(change(newPassword=permanent,passwordMode="permanent")["temporary"])
        login["password"]=permanent
        self.assertTrue(call(employee,"company-login",login)["ok"])
        change(action="delete")
        call(employee,"workspace",code=401)
        call(client(),"company-login",login,403)
        workspace=call(admin_one,"workspace")
        self.assertFalse(any(p["id"]==staff["id"] for p in workspace["staff"]))
        deleted=workspace["deletedStaff"][0]
        self.assertFalse(deleted["active"])
        self.assertEqual(deleted["id"],staff["id"])
        restore=dict(update,version=deleted["accountVersion"],action="restore")
        call(admin_one,"employees",dict(restore, action="delete"),409,"PUT")
        call(a,"employees",restore,403,"PUT")
        call(admin_one,"employees",restore,method="PUT")
        self.assertEqual(staff_entry()["workPhone"],profile["workPhone"])
        self.assertTrue(call(employee,"company-login",login)["ok"])
        self.assertEqual(call(employee,"workspace")["user"]["id"],staff["id"])
        # Existing suspension must survive archival and restoration, even via other access editors.
        assignment=dict(role="Team Member",unit=["HQ","Sales","General"],employment="Employee",active=False)
        assignment_path="organization/"+str(staff["id"])
        call(a,assignment_path,assignment,method="PUT")
        self.assertFalse(staff_entry()["active"])
        change(action="delete")
        call(a,assignment_path,dict(assignment,active=True),409,"PUT")
        archived=call(admin_one,"workspace")["deletedStaff"][0]
        call(admin_one,"employees",dict(restore,version=archived["accountVersion"]),method="PUT")
        self.assertFalse(staff_entry()["active"])
        call(client(),"company-login",login,403)
        self.assertEqual(call(b,"workspace")["user"]["email"],md["email"])
        check_worker(self, call(b,"workspace")["user"]["id"])
        call(admin,"platform/status/one",dict(status="Suspended"))
        call(a,"workspace",code=401)
        self.assertEqual(call(b,"workspace")["records"][0]["title"],"private-two")
        with m.engine.connect() as c:
            self.assertEqual(c.scalar(text("select count(*) from public.employees")),0)
            self.assertEqual(c.scalar(text("select count(*) from pg_tables where schemaname='laya_shared' and not rowsecurity")),0)

