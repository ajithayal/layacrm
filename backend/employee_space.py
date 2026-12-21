"""Personal employee records, team conversations and explicitly published resources."""
import base64
import json
import uuid
from io import BytesIO
from PIL import Image, ImageOps
from datetime import datetime, date, timedelta
from zoneinfo import ZoneInfo
from typing import Literal
from fastapi import Depends, Response, HTTPException
from pydantic import Field
from .main import app, engine, current, database, log
from .tenancy import ENABLED, ADMIN, Strict, check, sql
from . import mobile, delivery

if ENABLED:
    with engine.begin() as conn:
        run = conn.exec_driver_sql
        run("select pg_advisory_xact_lock(739125020)")
        run("""create table if not exists laya_shared.employee_space(
          tenant_id uuid not null default nullif(current_setting('laya.tenant',true),'')::uuid,
          id uuid primary key, owner int not null, kind text not null,
          recipients int[] not null, published boolean not null,
          body text not null, attachment text, created timestamptz default now(),
          foreign key(tenant_id,owner) references laya_shared.employees(tenant_id,id))""")
        run("alter table laya_shared.employee_space enable row level security")
        run("alter table laya_shared.employee_space force row level security")
        run("drop policy if exists employee_boundary on laya_shared.employee_space")
        run("""create policy employee_boundary on laya_shared.employee_space using
            (tenant_id=nullif(current_setting('laya.tenant',true),'')::uuid)""")
        run("grant select,insert,update,delete on laya_shared.employee_space to laya_workspace_v1")
        run("create index if not exists employee_space_owner on laya_shared.employee_space(tenant_id,owner,kind)")

PUBLIC = {'Announcement','HR policy','Company policy','Company document','Knowledge article'}
SHARED = {'Team chat','Project chat','Direct message','File','Team meeting','Project meeting','Meeting'}
MEETINGS = {'Team meeting','Project meeting','Meeting'}
PRIVATE = {'Birthday','Project','Milestone','Timesheet','Progress','Project document','Appraisal',
           'Emergency contact','Education','Experience','Bank','Tax declaration','KYC',
           'Personal document','Photo','Language','Notifications'}
ISSUED = {'Form 16','Employee document','Performance review','Assignment'}
SINGLE = {'Birthday','Photo','Language','Notifications','Bank'}
FILES = {'File','Project document','Photo','Personal document','KYC','Form 16','Employee document','Company document'}
READ = "(s.owner=:u or :u=any(s.recipients) or s.published)"
TYPES = {'pdf': ('application/pdf',b'%PDF-'), 'jpg': ('image/jpeg',b'\xff\xd8\xff'),
         'png': ('image/png',b'\x89PNG\r\n\x1a\n')}


class Entry(Strict):
    kind: str = Field(max_length=48)
    title: str = Field(min_length=1,max_length=150)
    detail: str = Field(default='',max_length=3000)
    project: str = Field(default='',max_length=150)
    day: str = Field(default='',max_length=32)
    amount: int | None = None
    recipients: list[int] = Field(default_factory=list,max_length=100)
    file: str = Field(default='',max_length=1500000)
    extension: Literal['','pdf','png','jpg'] = ''


def people(db, user):
    return [dict(r) for r in sql(db, """select e.id,e.name from employees e
        join mobile_grants g on g.employee=e.id and g.state='Active'
        left join memberships m on m.employee=e.id
        where coalesce(m.active,true) and e.role not in ('Asset Manager','Customer','Vendor')
        and e.id<>:u and e.role<>:admin_role and (:admin or (e.team=:team and e.department=:dept and e.branch=:branch
        and trim(e.team)<>'')) order by e.name""", u=user.id,admin=user.role==ADMIN,
        admin_role=ADMIN,team=user.team,dept=user.department,branch=user.branch).mappings()]


def access(db,user):
    if user.role == ADMIN:
        check(mobile.access(db,user)=='manage')
    else:
        mobile.grant(db,user)


def team_dates(db, user, peers):
    today = datetime.now(ZoneInfo('Asia/Kolkata')).date()
    upcoming = [today + timedelta(days=i) for i in range(30)]
    dates = {d.strftime('%m-%d'): d for d in upcoming}
    names = {p['id']: p['name'] for p in peers}
    names[user.id] = user.name
    events = []
    for row in sql(db, """select e.id,m.joined,s.body from employees e
            left join memberships m on m.employee=e.id
            left join employee_space s on s.owner=e.id and s.kind='Birthday'
            where e.id=any(cast(:ids as int[])) and coalesce(m.active,true)""",
            ids='{'+','.join(map(str,names))+'}'):
        def add(kind, key, since=None):
            event = dates.get(key)
            if key == '02-29' and not event:
                feb = dates.get('02-28')
                if feb and (feb+timedelta(days=1)).month == 3:
                    event = feb
            if event and (not since or event.year > since):
                events.append(dict(name=names[row.id], kind=kind, day=event,
                                   years=event.year-since if since else None))
        if row.body:
            add('Birthday',json.loads(delivery.unseal(row.body))['title'])
        if row.joined:
            try:
                joined = date.fromisoformat(row.joined)
            except ValueError:
                continue
            add('Anniversary',joined.strftime('%m-%d'),joined.year)
    return sorted(events,key=lambda e:(e['day'],e['name']))


@app.get('/api/v1/mobile/manage/space')
def space(response:Response,user=Depends(current),db=Depends(database)):
    access(db,user)
    response.headers['Cache-Control']='no-store'
    rows=sql(db,f"""select s.id,s.kind,s.owner,e.name,s.created,s.body,s.recipients
        from employee_space s join employees e on e.id=s.owner where {READ}
        order by s.created desc""",u=user.id)
    peers=people(db,user)
    events=team_dates(db,user,peers) if user.role!=ADMIN else []
    return dict(people=peers,events=events,entries=[dict(id=r.id,kind=r.kind,author=r.name,
        mine=r.owner==user.id,created=r.created,recipients=r.recipients,
        **json.loads(delivery.unseal(r.body))) for r in rows])


@app.post('/api/v1/mobile/manage/space')
def save(data:Entry,user=Depends(current),db=Depends(database)):
    access(db,user)
    k=data.kind
    admin=user.role==ADMIN
    check(k not in {"Project","Assignment","Progress"},"Use the Projects register.",403)
    check(k in (PUBLIC|ISSUED if admin else PRIVATE|SHARED))
    check(data.title.strip(),'Enter a title.',422)
    recipients=sorted(set(data.recipients))
    if k in SHARED|ISSUED:
        check(set(recipients)<={p['id'] for p in people(db,user)},'Choose authorized recipients.',403)
        if k in ISSUED|{'Direct message','File'}:
            check(len(recipients)==1,'Choose one recipient.',422)
        elif k != 'Meeting':
            check(recipients,'Choose participants.',422)
    else:
        check(not recipients)
    if k in {'Project chat','Project meeting','Milestone','Timesheet','Progress','Project document'}:
        check(data.project.strip(),'Enter a project name.',422)
    if k=='Birthday':
        try:
            parsed=date.fromisoformat('2000-'+data.title)
            check(parsed.strftime('%m-%d')==data.title,'Use month and day only.',422)
        except ValueError:
            check(False,'Choose a valid month and day.',422)
    if k=='Language':
        check(data.title in ('en-IN','ta-IN','hi-IN'))
    if k=='Notifications':
        check(data.title in ('All','Meetings only','Muted'))
    if k=='Progress':
        check(data.amount is not None and 0<=data.amount<=100,'Enter 0 to 100 percent.',422)
    if k=='Timesheet':
        check(data.amount and 1<=data.amount<=1440,'Enter minutes from 1 to 1440.',422)
    if k in MEETINGS|{'Timesheet','Milestone'} or data.day:
        try:
            datetime.fromisoformat(data.day)
        except ValueError:
            check(False,'Enter a valid date.',422)
    check(bool(data.file)==bool(data.extension) and (k in FILES)==bool(data.file),'Check the attachment.',422)
    if data.file:
        try:
            content=base64.b64decode(data.file,validate=True)
        except ValueError:
            check(False,'Invalid attachment.',422)
        check(len(content)<=1048576 and content.startswith(TYPES[data.extension][1])
              and not (k=='Photo' and data.extension=='pdf'),'Use a valid image or PDF up to 1 MB.',422)
    if k == 'Photo':
        data.file, data.extension = portrait(data.file), 'jpg'
        sql(db, "select id from employees where id=:uid for update", uid=user.id)
    if k in SINGLE:
        sql(db,'delete from employee_space where owner=:u and kind=:k',u=user.id,k=k)
    ref=uuid.uuid4()
    body=data.model_dump(exclude={'kind','recipients','file'})
    sql(db,"""insert into employee_space(id,owner,kind,recipients,published,body,attachment)
        values(:ref,:u,:k,cast(:recipients as int[]),:published,:body,:file)""",
        ref=ref,u=user.id,k=k,recipients='{'+','.join(map(str,recipients))+'}',published=k in PUBLIC,
        body=delivery.seal(json.dumps(body)),file=delivery.seal(data.file) if data.file else None)
    log(db,user,'Added '+k+' '+str(ref))
    db.commit()
    return {'id':ref}


def portrait(encoded):
    """Decode the actual image, bound pixel costs and discard embedded metadata."""
    try:
        raw = base64.b64decode(encoded, validate=True)
        check(len(raw) <= 1024 * 1024, "Choose a photo up to 1 MB.", 422)
        with Image.open(BytesIO(raw), formats=("JPEG", "PNG")) as image:
            check(image.width * image.height <= 16000000, "Choose a photo up to 16 megapixels.", 422)
            image.thumbnail((480, 480))
            clean = ImageOps.exif_transpose(image).convert("RGBA")
            canvas = Image.new("RGB", clean.size, "white")
            canvas.paste(clean, mask=clean.getchannel("A"))
            result = BytesIO()
            canvas.save(result, format="JPEG", quality=90)
            return base64.b64encode(result.getvalue()).decode("ascii")
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise HTTPException(422, "Choose a valid JPG or PNG photo.") from exc


def photo_id(db, uid):
    return sql(db, """select id from employee_space where owner=:uid and kind='Photo'
        order by created desc, id desc limit 1""", uid=uid).scalar()


def replace_photo(db, uid, encoded, previous):
    # Caller holds the employee lock. A self-service edit must not be overwritten.
    check(photo_id(db, uid) == previous, "Photo changed. Refresh the list before editing.", 409)
    photo = portrait(encoded) if encoded else None
    sql(db, "delete from employee_space where owner=:uid and kind='Photo'", uid=uid)
    if photo:
        body = dict(title="Profile photo", extension="jpg", detail="", day="", amount=None, project="")
        sql(db, """insert into employee_space(id,owner,kind,recipients,published,body,attachment)
            values(:ref,:uid,'Photo','{}',false,:body,:file)""", uid=uid, ref=uuid.uuid4(),
            body=delivery.seal(json.dumps(body)), file=delivery.seal(photo))


@app.get('/api/v1/employee-photo/{ref}')
def profile_photo(ref:uuid.UUID, user=Depends(current), db=Depends(database)):
    check(db.info.get("tenant"), "Photo unavailable.", 404)
    row = sql(db, """select body,attachment from employee_space
        where id=:ref and kind='Photo' and (owner=:uid or :admin)""",
        ref=ref, uid=user.id, admin=user.role == ADMIN).first()
    check(row and row.attachment, "Photo unavailable.", 404)
    ext = json.loads(delivery.unseal(row.body))["extension"]
    check(ext in ("jpg", "png"), "Photo unavailable.", 404)
    return Response(base64.b64decode(delivery.unseal(row.attachment)), media_type=TYPES[ext][0],
        headers={"Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff"})


@app.get('/api/v1/mobile/manage/space/{ref}')
def download(ref:uuid.UUID,user=Depends(current),db=Depends(database)):
    access(db,user)
    row=sql(db,f"""select kind,body,attachment from employee_space s
        where s.id=:ref and {READ}""",ref=ref,u=user.id).first()
    check(row and row.attachment,'File not found.',404)
    ext=json.loads(delivery.unseal(row.body))['extension']
    disposition='inline' if row.kind=='Photo' else 'attachment'
    return Response(base64.b64decode(delivery.unseal(row.attachment)),media_type=TYPES[ext][0],
        headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
        'Content-Disposition':f'{disposition}; filename="{ref}.{ext}"'})


@app.delete('/api/v1/mobile/manage/space/{ref}')
def remove(ref:uuid.UUID,user=Depends(current),db=Depends(database)):
    access(db,user)
    sql(db, "select id from employees where id=:uid for update", uid=user.id)
    row=sql(db,"delete from employee_space where id=:ref and owner=:u and kind not in ('Project','Assignment','Progress') returning kind",ref=ref,u=user.id).first()
    check(row,'Entry not found.',404)
    log(db,user,'Removed '+row.kind+' '+str(ref))
    db.commit()
    return {'ok':True}
