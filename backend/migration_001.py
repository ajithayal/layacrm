"""Provision empty shared schema. Never modify or infer ownership of public tables."""
from sqlalchemy import inspect, text

def migrate(engine,metadata):
    if engine.dialect.name!="postgresql":
        raise RuntimeError("Multi-company service requires PostgreSQL")
    with engine.begin() as conn:
        run=conn.exec_driver_sql
        run("SELECT pg_advisory_xact_lock(739125020)")
        run("CREATE SCHEMA IF NOT EXISTS laya_control")
        run("CREATE TABLE IF NOT EXISTS laya_control.migrations(version int primary key, applied timestamptz default now())")
        if run("SELECT 1 FROM laya_control.migrations WHERE version=1").scalar():return
        run("CREATE SCHEMA laya_shared")
        run("""DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='laya_workspace_v1') THEN
          CREATE ROLE laya_workspace_v1 NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
        END IF; END $$""")
        if run("SELECT rolsuper OR rolbypassrls OR rolcanlogin FROM pg_roles WHERE rolname='laya_workspace_v1'").scalar():
            raise RuntimeError("Unsafe tenant role")
        for sql in [
          "CREATE TABLE laya_control.platform(id int primary key check(id=1), email text unique not null, password text not null, public_registration boolean default false)",
          "CREATE TABLE laya_control.sessions(token text primary key, expires bigint not null)",
          "CREATE TABLE laya_control.jobs(token text primary key,email text not null,expires bigint not null,draft jsonb,tenant uuid unique)",
          "CREATE TABLE laya_control.tenants(id uuid primary key,code text unique not null,slug text unique not null,name text not null,status text not null,created timestamptz default now())",
          "CREATE TABLE laya_control.routes(token text primary key,tenant uuid not null references laya_control.tenants, expires bigint not null)",
          "CREATE TABLE laya_control.events(id bigserial primary key,at timestamptz default now(),event text not null)",
          "CREATE TABLE laya_shared.company_info(id serial primary key,admin_id integer not null,settings jsonb not null,revision integer not null,created timestamptz default now())",
          "CREATE TABLE laya_shared.company_files(id serial primary key,name text not null,content bytea not null)"
        ]:run(sql)
        # Use the same model definitions and indexes as the existing CRM.
        scoped=conn.execution_options(schema_translate_map={None:"laya_shared"})
        metadata.create_all(scoped,checkfirst=False)
        ins=inspect(conn)
        names=ins.get_table_names(schema="laya_shared")
        for name in names:
            t="laya_shared."+name
            run(f"""ALTER TABLE {t} ADD COLUMN tenant_id uuid NOT NULL DEFAULT nullif(current_setting('laya.tenant',true),'')::uuid REFERENCES laya_control.tenants(id)""")
            run(f"CREATE INDEX ON {t}(tenant_id)")
            if name=="custom_departments":
                run(f"ALTER TABLE {t} DROP CONSTRAINT custom_departments_pkey, ADD PRIMARY KEY(tenant_id,name)")
            for uq in ins.get_unique_constraints(name,schema="laya_shared"):
                cols=','.join(map(conn.dialect.identifier_preparer.quote,uq["column_names"]))
                run(f"""ALTER TABLE {t} DROP CONSTRAINT "{uq['name']}", ADD UNIQUE(tenant_id,{cols})""")
            if "id" in [c["name"] for c in ins.get_columns(name,schema="laya_shared")]:
                run(f"ALTER TABLE {t} ADD UNIQUE(tenant_id,id)")
        for name in names:
            t="laya_shared."+name
            for fk in ins.get_foreign_keys(name,schema="laya_shared"):
                if fk["constrained_columns"]==["tenant_id"]:continue
                target=fk["referred_table"]
                local=','.join(map(conn.dialect.identifier_preparer.quote,fk["constrained_columns"]))
                remote=','.join(fk["referred_columns"])
                run(f"""ALTER TABLE {t} DROP CONSTRAINT "{fk['name']}", ADD FOREIGN KEY(tenant_id,{local}) REFERENCES laya_shared.{target}(tenant_id,{remote})""")
            run(f"ALTER TABLE {t} ENABLE ROW LEVEL SECURITY")
            run(f"ALTER TABLE {t} FORCE ROW LEVEL SECURITY")
            expr="tenant_id=nullif(current_setting('laya.tenant',true),'')::uuid"
            run(f"CREATE POLICY tenant_boundary ON {t} USING ({expr}) WITH CHECK ({expr})")
        run("ALTER TABLE laya_shared.company_info ADD FOREIGN KEY(tenant_id,admin_id) REFERENCES laya_shared.employees(tenant_id,id)")
        run("GRANT USAGE ON SCHEMA laya_shared TO laya_workspace_v1")
        run("GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA laya_shared TO laya_workspace_v1")
        run("GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA laya_shared TO laya_workspace_v1")
        run("INSERT INTO laya_control.migrations(version) VALUES(1)")


