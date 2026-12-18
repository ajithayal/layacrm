"""Preview and atomically import register CSV files using normal record authorization."""

import csv
import io

from fastapi import Depends, HTTPException
from pydantic import Field, ValidationError
from sqlalchemy.exc import IntegrityError

from . import access, assets, enterprise, tenancy
from .main import Entry, app, current, database, log, save_entry, stages

BASE_COLUMNS = {"title", "stage", "due", "amount", "notes"}
ASSET_COLUMNS = set(
    "group type mode tag serial quantity condition location live stock faulty".split()
)


class ImportFile(tenancy.Strict):
    csv: str = Field(min_length=1, max_length=180_000)
    confirm: bool = False


def parse(kind, content, owner):
    reader = csv.DictReader(
        io.StringIO(content.removeprefix("\ufeff"), newline=""), strict=True
    )
    allowed = BASE_COLUMNS | (ASSET_COLUMNS if kind == assets.KIND else set())
    columns = reader.fieldnames or []
    mapped = [value.strip().lower() for value in columns]
    enterprise.check(
        "title" in mapped
        and len(set(mapped)) == len(mapped)
        and set(mapped) <= allowed,
        "Include title and use the column names in the CSV template.",
        422,
    )
    reader.fieldnames = mapped
    entries = []
    seen = set()
    for line, row in enumerate(reader, 2):
        enterprise.check(line <= 101, "Import up to 100 rows at a time.", 422)
        try:
            if None in row or None in row.values():
                raise ValueError("The number of fields does not match the header.")
            values = {key: value.strip() for key, value in row.items() if value.strip()}
            signature = tuple(sorted(values.items()))
            if signature in seen:
                raise ValueError("Duplicate row in this CSV.")
            seen.add(signature)
            fields = {
                key: value for key, value in values.items() if key in BASE_COLUMNS
            }
            fields.setdefault("stage", stages[kind][0])
            if kind == assets.KIND:
                detail = {
                    key: value for key, value in values.items() if key in ASSET_COLUMNS
                }
                if detail.get("mode", "Device") == "Device" and not detail.get("tag"):
                    raise ValueError("Device rows require an asset tag.")
                fields["asset"] = detail
            entries.append(Entry(kind=kind, owner=owner, **fields))
        except ValidationError as error:
            fields = ", ".join(
                ".".join(map(str, issue["loc"])) for issue in error.errors()
            )
            raise HTTPException(422, f"CSV row {line}: Check {fields}.") from error
        except ValueError as error:
            raise HTTPException(422, f"CSV row {line}: {error}") from error
    enterprise.check(entries, "Add at least one data row.", 422)
    return entries


@app.post("/api/v1/import/{kind}")
def import_records(
    kind: str, data: ImportFile, user=Depends(current), db=Depends(database)
):
    enterprise.check(
        kind in stages and access.allowed(db, user, kind, "Create"),
        "You do not have permission to import into this register.",
    )
    try:
        entries = parse(kind, data.csv, user.id)
    except csv.Error as error:
        raise HTTPException(
            422, "Invalid CSV. Check delimiters and quoted fields."
        ) from error
    with db.begin_nested() as batch:
        for line, entry in enumerate(entries, 2):
            try:
                result = save_entry(entry, None, user, db)
                if data.confirm and kind == assets.KIND:
                    log(db, user, f"Operator sheet import #{result['id']} · CSV")
                db.flush()
            except HTTPException as error:
                raise HTTPException(
                    error.status_code, f"CSV row {line}: {error.detail}"
                ) from error
            except IntegrityError as error:
                raise HTTPException(
                    409, f"CSV row {line}: Duplicate or conflicting record."
                ) from error
        if not data.confirm:
            batch.rollback()
    if data.confirm:
        log(db, user, f"Imported {len(entries)} {kind} records from CSV")
        db.commit()
    return {
        "count": len(entries),
        "rows": [{"title": entry.title, "stage": entry.stage} for entry in entries],
    }
