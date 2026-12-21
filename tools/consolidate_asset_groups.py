"""One-off, tenant-scoped local inventory group change. Preview unless --apply is given."""

import argparse
import json
import os
from collections import Counter
from pathlib import Path

from sqlalchemy import URL

NAME = "Laya Tech Pvt Ltd"


def consolidate(db, apply):
    from backend.tenancy import sql, enter

    tid = sql(db, "select id from laya_control.tenants where slug='layatech'").scalar_one()
    enter(db, tid)
    actor = sql(db, "select id from employees where role='Asset Manager'").scalar_one()
    rows = sql(db, """select id,asset->>'group' as origin from records
        where kind='IT assets' and asset is not null order by id for update""").all()
    print("Before", dict(Counter(row.origin for row in rows)))
    if not rows or not apply:
        return
    if not {row.origin for row in rows} <= {"LAYA", "Ayal Office", "Rentals", "Laya Tech Pvt. Ltd.", NAME}:
        raise ValueError("Unexpected group. Review inventory before proceeding.")
    def snapshot():
        return sql(db, """select id,asset-'group',asset_key,asset_profile,owner,stage,
            exists(select 1 from archived_records where record=records.id)
            from records where kind='IT assets' order by id""").all()

    before = snapshot()
    setting = sql(db,"select data->>'name' from asset_store where key='inventory/group'").scalar()
    if setting and setting != NAME:
        raise ValueError("Another inventory group is already configured.")
    if not setting:
        sql(db, """insert into asset_store(key,actor,data) values
            ('inventory/group',:actor,cast(:data as jsonb))""",
            actor=actor, data=json.dumps({"name":NAME}))
    changed = sql(db, """update records set
        title=case when stage='Balance' and title=(asset->>'group')||' · '||(asset->>'type')
              then :name||' · '||(asset->>'type') else title end,
        asset_history=coalesce(asset_history,'[]'::jsonb)||jsonb_build_array(jsonb_build_object(
            'actor','Local inventory migration','at',now(),'action','Group changed',
            'note',(asset->>'group')||' → '||:name)),
        asset=jsonb_set(asset,'{group}',to_jsonb(cast(:name as text))), version=version+1
        where kind='IT assets' and asset is not null and asset->>'group' is distinct from :name
        returning id""", name=NAME).all()
    if snapshot() != before or len(changed) != sum(row.origin != NAME for row in rows):
        raise RuntimeError("Preservation check failed. Rolling back.")
    db.commit()
    print(f"Updated {len(changed)}. Preserved assignments, statuses, QR keys and archive flags.")


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply",action="store_true")
    args=parser.parse_args()
    pw=next(s.split("=",1)[1] for s in Path(".env").read_text().splitlines() if s.startswith("POSTGRES_PASSWORD="))
    os.environ.update(CRM_TENANCY="1",DATABASE_URL=URL.create(
        "postgresql+pg8000",username="laya",password=pw,host="127.0.0.1",port=15432,
        database="laya").render_as_string(hide_password=False))
    from backend.main import Session, engine

    with Session(engine) as session:
        consolidate(session,args.apply)
