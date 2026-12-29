"""Idempotent migration script: copy all tables from PostgreSQL (Supabase) into MongoDB Atlas.

Usage:
    uv run python apps/api/scripts/migrate_supabase_to_mongodb.py
"""
from __future__ import annotations

import decimal
import sys
import uuid
from datetime import date, datetime
from pathlib import Path
from typing import Any

from pymongo import ReplaceOne
from sqlalchemy import inspect, text

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings
from app.core.database import engine
from app.core.mongo import ensure_mongo_indexes, get_mongo_db, mongo_configured


def _normalize_value(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, decimal.Decimal):
        return float(value)
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, datetime):
        return value
    if isinstance(value, date):
        return datetime(value.year, value.month, value.day)
    if isinstance(value, (bytes, bytearray, memoryview)):
        return bytes(value)
    if isinstance(value, list):
        return [_normalize_value(v) for v in value]
    if isinstance(value, dict):
        return {str(k): _normalize_value(v) for k, v in value.items()}
    return value


def main() -> None:
    if not mongo_configured():
        print("ERROR: MONGODB_URI is not set in .env. Add it first and re-run this script.")
        sys.exit(1)

    mongo_db = get_mongo_db()
    mongo_db.command("ping")
    print(f"Connected to MongoDB Atlas database: '{mongo_db.name}'")

    inspector = inspect(engine)
    tables = sorted(t for t in inspector.get_table_names(schema="public") if t != "alembic_version")
    print(f"Found {len(tables)} PostgreSQL tables to migrate.")

    total_docs = 0
    with engine.connect() as conn:
        for table in tables:
            cols = [c["name"] for c in inspector.get_columns(table, schema="public") if c["name"] != "search_tsv"]
            if not cols:
                continue
            col_sql = ", ".join(f'"{c}"' for c in cols)
            rows = conn.execute(text(f'SELECT {col_sql} FROM public."{table}"')).mappings().all()
            if not rows:
                print(f"  [skip] {table}: 0 rows")
                continue

            pk_cols = inspector.get_pk_constraint(table, schema="public").get("constrained_columns") or []
            ops: list[ReplaceOne] = []
            for row in rows:
                doc: dict[str, Any] = {str(k): _normalize_value(v) for k, v in dict(row).items()}
                if "id" in doc and doc["id"] is not None:
                    doc["_id"] = str(doc.pop("id"))
                elif pk_cols:
                    doc["_id"] = ":".join(str(doc.get(p, "")) for p in pk_cols)
                else:
                    doc["_id"] = str(uuid.uuid4())
                ops.append(ReplaceOne({"_id": doc["_id"]}, doc, upsert=True))

            mongo_db[table].bulk_write(ops, ordered=False)
            total_docs += len(ops)
            print(f"  [ok]   {table}: {len(ops)} docs migrated")

    ensure_mongo_indexes(mongo_db)
    print(f"\nMIGRATION COMPLETE: {total_docs} documents across {len(tables)} collections -> '{mongo_db.name}'.")


if __name__ == "__main__":
    main()
