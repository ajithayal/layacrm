"""Seed only the loopback employee dashboard showcase in a disposable QA database."""
import json, os, uuid
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from backend.main import Session, engine, Record, hasher
from backend.tenancy import enter, settings, sql
from backend.delivery import seal
from backend.employee_space import people
from backend.main import Employee
from .enterprise_fixture import guard


def seed():
    guard()
    assert os.environ['QA_PG_PORT'] == str(engine.url.port)
    assert engine.url.database.startswith('qa_ui_')
    now = datetime.now(ZoneInfo('Asia/Kolkata'))
    today = now.date()
    def day(offset):
        return today + timedelta(days=offset)
    with Session(engine) as db:
        tid = sql(db,"select id from laya_control.tenants where code='layatech-demo'").scalar_one()
        enter(db,tid)
        uid = sql(db,"select id from employees where login_alias='employee'").scalar_one()
        admin = sql(db,"select id from employees where login_alias='admin'").scalar_one()
        user = db.get(Employee,uid)
        user.name = 'Ajith · Demo'
        user.password = hasher.hash(os.environ.pop('DASHBOARD_DEMO_PASSWORD'))
        peers = people(db,user)
        assert len(peers)>=6
        def entry(owner,kind,title,detail='',project='',amount=None,due='',offset=0):
            data=dict(title=title,detail=detail,project=project,amount=amount,day=due,extension='')
            sql(db,"""insert into employee_space(id,owner,kind,recipients,published,body,created)
                values(:id,:owner,:kind,'{}',:public,:body,:created)""",
                id=uuid.uuid4(),owner=owner,kind=kind,public=kind=='Announcement',
                body=seal(json.dumps(data)),created=now-timedelta(minutes=offset))
        for i,name in enumerate(['Priya Raman','Arun Kumar','Divya Raj','Karthik Iyer','Meera Nair','Vijay Anand']):
            pid=peers[i]['id']
            sql(db,'update employees set name=:name where id=:id',name=name,id=pid)
            if i<3:
                entry(pid,'Birthday',day([0,4,12][i]).strftime('%m-%d'))
            else:
                anniversary=day([0,6,15][i-3])
                joined=anniversary.replace(year=anniversary.year-[5,3,2][i-3],day=min(28,anniversary.day) if anniversary.month==2 else anniversary.day)
                sql(db,"""insert into memberships(employee,joined,active,admin) values(:id,:joined,true,false)
                        on conflict(employee) do update set joined=excluded.joined""",id=pid,joined=joined.isoformat())
        for i,(title,note) in enumerate([
            ('Team town hall','Join the monthly team update on Friday at 4 PM in the main conference room.'),
            ('Chennai office network maintenance','Wi-Fi maintenance is scheduled for Saturday from 8 to 9 PM.'),
            ('Learning sessions are open','Register for the cloud operations workshop through HRD.')]):
            entry(admin,'Announcement',title,note,offset=1440*i+10)
        for i,(title,progress) in enumerate([('Chennai network upgrade',85),('Cloud backup rollout',60),('Laptop refresh',45),('Service desk migration',30),('Branch Wi-Fi survey',100)]):
            record=Record(owner=uid,kind="Projects",title=title,stage="Completed" if progress==100 else "Planned" if i==3 else "In progress",due=day([2,5,9,16,0][i]).isoformat(),created=(now-timedelta(minutes=100+i*1440)).isoformat())
            db.add(record)
            db.flush()
            sql(db,"update records set project_details=cast(:p as jsonb) where id=:id",id=record.id,p=json.dumps(dict(client=['Chennai HQ','Cloud operations','IT services','Help desk','Branch office'][i],priority=['High','Medium','High','Medium','Low'][i],start=day(-7-i).isoformat(),pipeline=['Test','Develop','Design','Plan','Handover'][i],hours=20+i*8)))
        for i,(title,stage) in enumerate([('Check firewall logs','In progress'),('Verify backup restore','Open'),('Assign new laptops','Open'),('Update support guide','In progress'),('Submit site survey','Done')]):
            db.add(Record(owner=uid,kind='Tasks',title=title,stage=stage,due=day(i).isoformat(),created=(now-timedelta(hours=i+1)).isoformat()))
        cfg=settings(db)
        cfg['leave_allocations']=[dict(id=str(uuid.uuid4()),employee=uid,name='Annual leave',first=day(-90).isoformat(),last=day(274).isoformat(),half_days=24)]
        cfg['holidays']=[dict(id=str(uuid.uuid4()),name=name,day=day(i).isoformat(),branch='') for i,name in [(5,'Company holiday'),(14,'Team wellness day'),(24,'Regional holiday')]]
        sql(db,'update company_info set settings=cast(:s as jsonb)',s=json.dumps(cfg))
        sql(db,"update mobile_grants set required_minutes=540,shift='General shift' where employee=:id",id=uid)
        sql(db,"delete from punches where employee=:id",id=uid)
        for i in range(1,15):
            d=day(-i)
            if d.weekday()>4:continue
            start=now.replace(hour=9,minute=0,second=0,microsecond=0)-timedelta(days=i)
            for action,at in [('Punch in',start),('Punch out',start+timedelta(minutes=480+(i*39)%110))]:
                sql(db,"insert into punches(employee,id,kind,at,shift,status,required_minutes,work_mode) values(:u,:id,:k,:at,'General shift','Recorded',540,'Office')",u=uid,id=uuid.uuid4(),k=action,at=at)
        sql(db,"insert into punches(employee,id,kind,at,shift,status,required_minutes,work_mode) values(:u,:id,'Punch in',:at,'General shift','Recorded',540,'Office')",u=uid,id=uuid.uuid4(),at=max(now-timedelta(hours=5,minutes=30),now.replace(hour=0,minute=0,second=0)))
        db.commit()
        print('Employee dashboard sample data ready',flush=True)
