"""Tenant operations with immutable posting history and server-side authorization."""
from datetime import date, datetime, timezone, timedelta
from decimal import Decimal, ROUND_HALF_UP
import json,uuid,hashlib
from typing import Literal
from fastapi import Depends
from pydantic import Field
from sqlalchemy import select
from .main import app,engine,current,database,Record,Employee,scope,log,now
from .tenancy import Strict,check,sql,ENABLED
from . import access,enterprise,mobile,saas

def migrate():
    with engine.begin() as conn:
        run=conn.exec_driver_sql
        run("select pg_advisory_xact_lock(739125020)")
        if run("select 1 from laya_control.migrations where version=5").scalar():return
        run("""create table laya_shared.operations(
          tenant_id uuid not null default nullif(current_setting('laya.tenant',true),'')::uuid,
          request uuid not null, fingerprint text not null, actor int not null, record int not null,
          action text not null, at timestamptz not null default clock_timestamp(),
          ref text not null, amount bigint not null check(amount>=0), debit text, credit text,
          detail jsonb not null, primary key(tenant_id,request),
          check((debit is null and credit is null) or (debit is not null and credit is not null and debit<>credit and amount>0)),
          foreign key(tenant_id,actor) references laya_shared.employees(tenant_id,id),
          foreign key(tenant_id,record) references laya_shared.records(tenant_id,id))""")
        run("create index on laya_shared.operations(tenant_id,record,at)")
        run("create unique index bank_reference on laya_shared.operations(tenant_id,lower(ref)) where action='Match'")
        run("create unique index wage_period on laya_shared.operations(tenant_id,ref) where action='Payroll'")
        run("alter table laya_shared.operations enable row level security")
        run("alter table laya_shared.operations force row level security")
        expr="tenant_id=nullif(current_setting('laya.tenant',true),'')::uuid"
        run(f"create policy tenant_boundary on laya_shared.operations using ({expr}) with check ({expr})")
        run("grant select,insert,delete on laya_shared.operations to laya_workspace_v1")
        run("insert into laya_control.migrations(version) values(5)")

if ENABLED:migrate()

def route_request(db,customer,row):
    department='Support' if row.kind=='Tickets' else 'Purchase'
    candidates=db.scalars(select(Employee).where(Employee.branch==customer.branch, Employee.department==department, Employee.role.in_(['Manager','Team Leader','Team Member'])).order_by(Employee.id))
    for employee in candidates:
        if enterprise.active(db,employee.id) and access.allowed(db,employee,row.kind,'Edit',employee) and access.allowed(db,employee,row.kind,'Notes',employee):
            row.owner=employee.id
            break
    if row.kind=='Tickets':
        row.due=(datetime.now(timezone.utc)+timedelta(hours=24)).date().isoformat()
        sql(db,"""insert into operations(request,fingerprint,actor,record,action,ref,amount,detail)
            values(:id,'system',:u,:r,'Reported','Customer submission',0,'{}')""",id=uuid.uuid4(),u=customer.id,r=row.id)
    elif row.owner!=customer.id:
        sql(db,"""insert into operations(request,fingerprint,actor,record,action,ref,amount,detail)
            values(:id,'system',:u,:r,'Submitted','Vendor quotation',0,'{}')""",id=uuid.uuid4(),u=customer.id,r=row.id)

def shares(db,uid):
    return list(sql(db,"select record from operations where actor=:u and action in ('Reported','Submitted')",u=uid).scalars())

def protected(db,rid):
    if db.info.get('tenant'):
        check(not sql(db,"select 1 from operations where record=:r and action<>'Submitted' limit 1",r=rid).scalar(),'A posting or service history exists. Use the workflow controls.',409)

def require(db,user,row,*actions):
    check(db.info.get('tenant') and row and not db.get(access.Archived,row.id))
    target=db.scalar(scope(user,select(Employee).where(Employee.id==row.owner)))
    rights=access.effective(db,user)
    check(target and all(access.permits(rights,user,row.kind,k,target) for k in ('View',*actions)))
    return target

def history(db,rid):
    return [dict(row) for row in sql(db,'select request,actor,action,at,ref,amount,debit,credit,detail from operations where record=:r order by at,request',r=rid).mappings()]

def stock(events):
    bins={}
    for event in events:
        if event['action'] not in ('Receive','Issue','Transfer','Return'):continue
        d=event['detail']
        key=(d['site'],d['serial'])
        q,v=bins.get(key,(0,0))
        sign=1 if event['action'] in ('Receive','Return') else -1
        bins[key]=(q+sign*d['units'],v+sign*event['amount'])
        if event['action']=='Transfer':
            key=(d['destination'],d['serial'])
            q,v=bins.get(key,(0,0))
            bins[key]=(q+d['units'],v+event['amount'])
    return [dict(site=k[0],serial=k[1],units=q,value=v) for k,(q,v) in bins.items() if q]

def status(row,events):
    if row.kind=='Inventory':
        bins=stock(events)
        return dict(bins=bins,units=sum(b['units'] for b in bins),value=sum(b['value'] for b in bins))
    if row.kind=='Invoices':
        return dict(outstanding=sum(e['amount']*(1 if e['action']=='Invoice' else -1 if e['action']=='Collect' else 0) for e in events))
    if row.kind=='Tickets':
        base=next((e['at'] for e in reversed(events) if e['action']=='Reopen'),datetime.fromisoformat(row.created))
        due=base+timedelta(hours=24)
        return dict(deadline=due,escalated=row.stage not in ('Resolved','Closed') and due<datetime.now(timezone.utc))
    return {}

FINANCIAL=('Inventory','Invoices','Payroll')
@app.get('/api/v1/operations/{rid}')
def details(rid:int,user=Depends(current),db=Depends(database)):
    row=db.get(Record,rid)
    check(row and row.kind in (*FINANCIAL,'Tickets','AMC contracts','FMS contracts','Projects'))
    require(db,user,row,'Value' if row.kind in FINANCIAL else 'Notes')
    events=history(db,rid)
    return dict(events=events,version=row.version,stage=row.stage,**status(row,events))

class Action(Strict):
    request:uuid.UUID
    version:int=Field(ge=1)
    action:Literal['Receive','Issue','Transfer','Return','Invoice','Collect','Match','Payroll','Start','Resolve','Reopen','Close','Renew','Handover','Rate']
    ref:str=Field(min_length=1,max_length=180)
    site:str=Field('',max_length=60)
    destination:str=Field('',max_length=60)
    serial:str=Field('',max_length=80)
    units:int=Field(0,ge=0,le=1000000)
    amount:int=Field(0,ge=0,le=2000000000)
    original:uuid.UUID|None=None
    ends:date|None=None
    employee:int|None=None
    month:str=''
    allowance:int=Field(0,ge=0,le=100000000)
    deduction:int=Field(0,ge=0,le=100000000)
    regular:int=Field(160,ge=1,le=744)
    overtime:int=Field(0,ge=0,le=10000000)

def wages(db,user,data):
    check('Employee app' in db.info['enabled'] and data.employee and data.amount,'Select an employee and rate.',422)
    employee=db.scalar(scope(user,select(Employee).where(Employee.id==data.employee)))
    check(employee and employee.role not in ('Customer','Vendor','Company CRM Administrator') and enterprise.active(db,employee.id))
    check(data.month<date.today().strftime('%Y-%m'),'Choose a completed month.',422)
    periods=[r for r in mobile.hours(db,data.month) if r.employee==data.employee]
    check(periods and not any(p.exceptions for p in periods),'Resolve missing or pending attendance before processing payroll.',409)
    hours=sum(p.hours for p in periods)
    base=min(hours,data.regular)
    extra=max(hours-data.regular,0)
    check(not extra or data.overtime,'Enter the overtime hourly rate.',422)
    gross=int(Decimal(base*data.amount+extra*data.overtime+data.allowance).quantize(Decimal(1),rounding=ROUND_HALF_UP))
    net=gross-data.deduction
    check(0<net<=2000000000,'Check earnings and deductions.',422)
    return dict(name=employee.name,employee=employee.id,month=data.month,hours=str(hours),overtimeHours=str(extra),rate=data.amount,overtimeRate=data.overtime,allowance=data.allowance,gross=gross,deduction=data.deduction,net=net)

def inventory(db,row,data,events):
    a=data.action
    site,serial,dest=data.site.casefold(),data.serial.upper(),data.destination.casefold()
    check(site and data.units and (not serial or data.units==1),'Provide a warehouse and positive quantity. Serialized entries use one unit.',422)
    bins=stock(events)
    item=next((b for b in bins if b['site']==site and b['serial']==serial),None)
    accounts={'Receive':('Stock','Goods received clearing'),'Issue':('Cost of goods','Stock'),'Return':('Stock','Cost of goods'),'Transfer':(None,None)}
    if a=='Receive':
        check(data.amount,'Enter the unit cost.',422)
        if serial:
            check(not sql(db,"select 1 from operations where action='Receive' and detail->>'serial'=:s",s=serial).scalar(),'Serial already received. Use a return for issued stock.',409)
        value=data.units*data.amount
    elif a=='Return':
        prior=next((e for e in events if e['request']==data.original and e['action']=='Issue'),None)
        check(prior and prior['detail']['serial']==serial and prior['detail']['units']==data.units and not any(e['detail'].get('original')==str(data.original) for e in events),'Select an unreturned issue and its original quantity and serial.',409)
        value=prior['amount']
    else:
        check(item and item['units']>=data.units,'Insufficient stock at this warehouse.',409)
        check(a!='Transfer' or (dest and site!=dest),'Choose a different destination.',422)
        value=int((Decimal(item['value'])*data.units/item['units']).quantize(Decimal(1),rounding=ROUND_HALF_UP))
    return value,accounts[a],dict(site=site,destination=dest if a=='Transfer' else '',serial=serial,units=data.units,original=str(data.original) if a=='Return' else None)

@app.post('/api/v1/operations/{rid}')
@app.post('/api/v1/portal/ticket/{rid}')
def post(rid:int,data:Action,user=Depends(current),db=Depends(database)):
    check(db.info.get('tenant'))
    saas.lock(db,db.info['tenant'])
    row=db.scalar(select(Record).where(Record.id==rid).with_for_update())
    check(row and not db.get(access.Archived,rid))
    a=data.action
    portal=user.role=='Customer'
    if portal:
        check(row.kind=='Tickets' and (row.owner==user.id or rid in shares(db,user.id)) and a in ('Rate','Reopen') and 'Tickets' in db.info['enabled'] and not {'Edit','View'}.intersection(db.info['license']['restrictions']))
    else:
        check(user.role!='Vendor' and a!='Rate')
        require(db,user,row,'Edit','Value' if row.kind in FINANCIAL else 'Notes')
    fingerprint=hashlib.sha256(data.model_dump_json().encode()).hexdigest()
    old=sql(db,'select actor,fingerprint,record from operations where request=:k',k=data.request).first()
    if old:
        check(old.actor==user.id and old.record==rid and old.fingerprint==fingerprint,'Request already processed.',409)
        return {'ok':True}
    check(row.version==data.version,'Refresh before posting.',409)
    enterprise.guard_edit(db,row)
    events=history(db,rid)
    ref=data.ref
    amount=0
    debit=credit=None
    detail={}
    if row.kind=='Inventory' and a in ('Receive','Transfer','Issue','Return'):
        amount,(debit,credit),detail=inventory(db,row,data,events)
        total=sum(b['units'] for b in stock(events))+(data.units if a in ('Receive','Return') else -data.units if a=='Issue' else 0)
        row.stage='Available' if total else 'Issued'
    elif row.kind=='Invoices' and a in ('Invoice','Collect','Match'):
        if a=='Invoice':
            check(not events and row.amount and row.stage not in ('Paid','Cancelled'),'Select an unposted unpaid invoice with a positive value.',409)
            amount=row.amount
            debit,credit='Receivables','Sales'
            row.stage='Issued'
        elif a=='Collect':
            due=status(row,events)['outstanding']
            check(0<data.amount<=due,'Collection exceeds the posted balance.',409)
            amount=data.amount
            debit,credit='Bank','Receivables'
            if amount==due:row.stage='Paid'
        else:
            receipt=next((e for e in events if e['request']==data.original and e['action']=='Collect'),None)
            check(receipt and data.amount==receipt['amount'] and not any(e['detail'].get('original')==str(data.original) for e in events),'Select an unmatched collection with the same amount.',409)
            check(not sql(db,"select 1 from operations where action='Match' and lower(ref)=lower(:r)",r=ref).scalar(),'Statement reference already matched.',409)
            detail=dict(original=str(data.original),matched=data.amount)
    elif row.kind=='Payroll' and a=='Payroll':
        require(db,user,row,'Approve')
        check(not events and row.stage in ('Draft','Reviewed'),'Use a new payroll draft.',409)
        detail=wages(db,user,data)
        ref=f'{data.employee}/{data.month}'
        check(not sql(db,"select 1 from operations where action='Payroll' and ref=:r",r=ref).scalar(),'Employee payroll already processed for this month.',409)
        detail['reference']=data.ref
        amount=row.amount=detail['net']
        debit,credit='Payroll expense','Payroll payable'
        row.stage='Processed'
    elif row.kind=='Tickets':
        paths={'Start':(('Open',),'In progress'),'Resolve':(('In progress',),'Resolved'),'Close':(('Resolved',),'Closed'),'Reopen':(('Closed','Resolved'),'Open'),'Rate':(('Resolved','Closed'),row.stage)}
        check(a in paths and row.stage in paths[a][0],'Invalid ticket transition.',409)
        if a=='Rate':
            check(1<=data.units<=5 and not any(e['action']=='Rate' for e in events),'Choose 1 to 5 stars once.',409)
            detail=dict(stars=data.units)
        detail['previous']=row.stage
        row.stage=paths[a][1]
        if a=='Reopen':row.due=(datetime.now(timezone.utc)+timedelta(hours=24)).date().isoformat()
    elif row.kind in ('AMC contracts','FMS contracts') and a=='Renew':
        require(db,user,row,'Create')
        check(row.owner==user.id or access.allowed(db,user,row.kind,'Assign',db.get(Employee,row.owner)))
        check(data.ends and str(data.ends)>max(str(date.today()),row.due or '') and row.stage in ('Active','Renewal due','Expired'),'Select a later expiry for an eligible contract.',422)
        renewed=Record(kind=row.kind,title=row.title,owner=row.owner,amount=row.amount,notes=row.notes,created=now(),due=str(data.ends),stage='Active')
        require(db,user,row,'Value')
        db.add(renewed);db.flush()
        sql(db,'insert into record_sources(child,source) values(:c,:s)',c=renewed.id,s=row.id)
        enterprise.track(db,renewed.id,user.id)
        detail=dict(renewal=renewed.id,expires=str(data.ends))
        row.stage='Renewed'
    elif row.kind=='Projects' and a=='Handover':
        check(row.stage=='In progress','Only an active project can be handed over.',409)
        check(not sql(db,"select 1 from record_sources s join records r on r.id=s.child where s.source=:r and r.kind='Tasks' and r.stage<>'Done' and not exists(select 1 from archived_records where record=r.id)",r=rid).scalar(),'Complete the outstanding project tasks first.',409)
        row.stage='Completed'
    else:check(False,'Action unavailable for this register.',422)
    row.version+=1
    sql(db,"""insert into operations(request,fingerprint,actor,record,action,ref,amount,debit,credit,detail)
        values(:k,:f,:u,:r,:a,:ref,:v,:d,:c,cast(:j as jsonb))""",k=data.request,f=fingerprint,u=user.id,r=rid,a=a,ref=ref,v=amount,d=debit,c=credit,j=json.dumps(detail))
    enterprise.track(db,rid,user.id)
    log(db,user,f'{a} · {row.kind} #{rid}')
    db.commit()
    return {'ok':True}

@app.get('/api/v1/mobile/payslips')
def payslips(user=Depends(current),db=Depends(database)):
    mobile.grant(db,user)
    check("Payroll" in db.info['enabled'] and not {'View','Value'}.intersection(db.info['license']['restrictions']))
    return [dict(r.detail,at=r.at) for r in sql(db,"select at,detail from operations where action='Payroll' and detail->>'employee'=:uid order by at desc",uid=str(user.id))]
