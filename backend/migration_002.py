"""Add the platform control tables. No inferred ownership of legacy public records."""

import json
from sqlalchemy import text

DDL = """
CREATE TABLE laya_control.plans(code text primary key,config jsonb not null,updated timestamptz default now());
CREATE TABLE laya_control.licenses(
 tenant uuid primary key references laya_control.tenants, id uuid unique not null default gen_random_uuid(),
 plan text not null references laya_control.plans,kind text not null,starts date not null,ends date,
 seats int not null check(seats>0),branches int not null check(branches>0),storage int not null check(storage>0),
 modules jsonb not null,restrictions jsonb not null default '[]',renew boolean not null default false,
 remarks text not null default '',state text not null default 'Active' check(state in ('Active','Suspended','Revoked')),
 activated timestamptz, version int not null default 1,updated timestamptz default now(),check(ends is null or ends>=starts));
CREATE INDEX ON laya_control.licenses(ends);
CREATE TABLE laya_control.codes(
 hash text primary key,tenant uuid not null references laya_control.licenses, purpose text not null,
 employee int not null,created timestamptz default now(),expires timestamptz not null,used timestamptz, revoked timestamptz,
 foreign key(tenant,employee) references laya_shared.employees(tenant_id,id));
CREATE UNIQUE INDEX current_code ON laya_control.codes(tenant,purpose,employee) where used is null and revoked is null;
CREATE TABLE laya_control.mail_service(
 id int primary key check(id=1),secret text,enabled boolean not null default false,
 tested timestamptz,result text,last_sent timestamptz,updated timestamptz,heartbeat timestamptz);
INSERT INTO laya_control.mail_service(id) values(1);
CREATE TABLE laya_control.outbox(
 id bigserial primary key, tenant uuid references laya_control.tenants, kind text not null,
 dedup text unique not null,payload text,token_hash text references laya_control.codes,
 state text not null,attempts int not null default 0,reason text,
 created timestamptz default now(),due timestamptz default now(),sent timestamptz);
CREATE INDEX ON laya_control.outbox(state,due);
CREATE INDEX ON laya_control.outbox(tenant,created);
CREATE TABLE laya_control.delivery(id bigserial primary key,job bigint references laya_control.outbox,at timestamptz default now(),result text,reason text);
CREATE TABLE laya_control.activity(id bigserial primary key,tenant uuid references laya_control.tenants,
 actor text not null,action text not null,resource text,at timestamptz default now(),ip text,
 request_id uuid not null,result text not null,summary text);
CREATE INDEX ON laya_control.activity(tenant,at);
CREATE TABLE laya_control.drafts(id uuid primary key,data jsonb not null,updated timestamptz default now());
CREATE TABLE laya_control.requests(id uuid primary key,tenant uuid unique references laya_control.tenants,fingerprint text not null);
CREATE TABLE laya_control.security(identity text primary key,failures int default 0,locked_until timestamptz,seed text,confirmed boolean default false,last_step bigint);
CREATE TABLE laya_control.backups(id uuid primary key,tenant uuid references laya_control.tenants,created timestamptz default now(),size bigint,status text not null,verified timestamptz);
CREATE TABLE laya_control.preferences(id int primary key check(id=1),settings jsonb not null);
INSERT INTO laya_control.preferences VALUES (1,'{"maintenance":false,"retention":30,"schedule":false,"reminders":true,"passwordMin":12,"sessionHours":8,"title":"LAYA CRM"}');
"""


def migrate(engine, modules):
    with engine.begin() as c:
        run = c.exec_driver_sql
        run("select pg_advisory_xact_lock(739125020)")
        if run("select 1 from laya_control.migrations where version=2").scalar():
            return
        for stmt in DDL.split(";"):
            if stmt.strip():
                run(stmt)
        for name in [
            "Free Trial",
            "Basic",
            "Standard",
            "Professional",
            "Enterprise",
            "Custom",
            "Legacy",
        ]:
            legacy = name == "Legacy"
            cfg = dict(
                name=name,
                code=name.upper().replace(" ", "_"),
                description="",
                monthly=0,
                annual=0,
                currency="INR",
                seats=2147483647 if legacy else 10,
                branches=2147483647 if legacy else 5,
                storage=2147483647 if legacy else 1024,
                modules=modules,
                restrictions=[],
                support="",
                trial=14,
                days=365,
                status="Active" if name in ("Custom", "Free Trial") else "Inactive",
            )
            c.execute(
                text(
                    "insert into laya_control.plans values(:c,cast(:v as jsonb),now())"
                ),
                dict(c=cfg["code"], v=json.dumps(cfg)),
            )
        run(
            """INSERT INTO laya_control.licenses(tenant,plan,kind,starts,seats,branches,storage,modules,activated)
      SELECT id,'LEGACY','Lifetime',created::date,2147483647,2147483647,2147483647,
      (select config->'modules' from laya_control.plans where code='LEGACY'),created from laya_control.tenants"""
        )
        run("insert into laya_control.migrations(version) values(2)")
