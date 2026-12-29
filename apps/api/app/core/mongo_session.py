"""MongoDB Atlas unit-of-work session & SQLAlchemy-compatible query layer.

When `MONGODB_URI` is configured, `get_db()` yields `MongoSession(get_mongo_db())`
so all 17 FastAPI routers and services read/write 100% natively on MongoDB Atlas
with zero split-brain against PostgreSQL.
"""
from __future__ import annotations

import logging
import re
from copy import deepcopy
from dataclasses import dataclass
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any

from pymongo.database import Database
from pymongo.errors import DuplicateKeyError
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm.attributes import InstrumentedAttribute, set_committed_value
from sqlalchemy.sql import operators
from sqlalchemy.sql.elements import (
    BinaryExpression,
    BooleanClauseList,
    False_,
    Grouping,
    Label,
    Null,
    True_,
    UnaryExpression,
)
from sqlalchemy.sql.functions import FunctionElement

from app.core.mongo import uid, utcnow

logger = logging.getLogger("mastry.mongo_session")

_SKIP_COLS = frozenset({"search_tsv"})


class _MongoDialect:
    name = "mongodb"


class _MongoBind:
    dialect = _MongoDialect()


class _FakeResultRow:
    def __init__(self, data: dict[str, Any]):
        self._data = data

    def mappings(self) -> "_FakeResultRow":
        return self

    def one(self) -> dict[str, Any]:
        return self._data

    def first(self) -> dict[str, Any]:
        return self._data

    def all(self) -> list[dict[str, Any]]:
        return [self._data]


def _col_name(expr: Any) -> str | None:
    if isinstance(expr, InstrumentedAttribute):
        return expr.key
    if hasattr(expr, "name") and isinstance(expr.name, str):
        return expr.name
    return None


def _table_to_model(table_name: str) -> type | None:
    from app.core.database import Base
    for mapper in Base.registry.mappers:
        if getattr(mapper.class_, "__tablename__", None) == table_name:
            return mapper.class_
    return None


def _entity_model(entity: Any) -> type | None:
    if isinstance(entity, type) and hasattr(entity, "__tablename__"):
        return entity
    if isinstance(entity, InstrumentedAttribute):
        return entity.class_
    if isinstance(entity, FunctionElement):
        for clause in entity.clauses:
            found = _entity_model(clause)
            if found is not None:
                return found
    if hasattr(entity, "table") and hasattr(entity.table, "name"):
        return _table_to_model(str(entity.table.name))
    if hasattr(entity, "element"):
        return _entity_model(entity.element)
    return None


def _norm_value(val: Any) -> Any:
    if val is None:
        return None
    if isinstance(val, Decimal):
        return float(val)
    if isinstance(val, datetime):
        return val if val.tzinfo else val.replace(tzinfo=timezone.utc)
    if isinstance(val, date):
        return datetime(val.year, val.month, val.day, tzinfo=timezone.utc)
    if isinstance(val, tuple):
        return [_norm_value(v) for v in val]
    if isinstance(val, list):
        return [_norm_value(v) for v in val]
    if isinstance(val, dict):
        return {str(k): _norm_value(v) for k, v in val.items()}
    if hasattr(val, "value") and not isinstance(val, (str, bytes)):
        return val.value
    return val


def _extract_literal(expr: Any) -> Any:
    if isinstance(expr, Null):
        return None
    if isinstance(expr, True_):
        return True
    if isinstance(expr, False_):
        return False
    if hasattr(expr, "value"):
        return _norm_value(expr.value)
    if hasattr(expr, "effective_value"):
        return _norm_value(expr.effective_value)
    return _norm_value(expr)


def _like_to_regex(pattern: str) -> str:
    escaped = re.escape(pattern)
    escaped = escaped.replace(r"\%", ".*").replace("%", ".*")
    escaped = escaped.replace(r"\_", ".").replace("_", ".")
    return f"^{escaped}$"


def _field_key(model: type, col: str) -> str:
    pk_cols = _get_pk_cols(model)
    if len(pk_cols) == 1 and col == pk_cols[0]:
        return "_id"
    return col


def _get_pk_cols(model: type) -> tuple[str, ...]:
    mapper = sa_inspect(model)
    return tuple(c.key for c in mapper.primary_key)


def _get_col_defaults(model: type) -> dict[str, Any]:
    mapper = sa_inspect(model)
    defaults: dict[str, Any] = {}
    for prop in mapper.column_attrs:
        col = prop.columns[0]
        if col.key in _SKIP_COLS:
            continue
        if col.default is not None:
            if col.default.is_scalar:
                defaults[col.key] = deepcopy(col.default.arg)
            elif col.default.is_callable:
                try:
                    defaults[col.key] = col.default.arg(None)
                except TypeError:
                    try:
                        defaults[col.key] = col.default.arg()
                    except Exception:
                        pass
    return defaults


def _get_col_onupdates(model: type) -> dict[str, Any]:
    mapper = sa_inspect(model)
    out: dict[str, Any] = {}
    for prop in mapper.column_attrs:
        col = prop.columns[0]
        if col.onupdate is not None and col.onupdate.is_callable:
            out[col.key] = col.onupdate.arg
    return out


def _get_col_names(model: type) -> tuple[str, ...]:
    mapper = sa_inspect(model)
    return tuple(p.key for p in mapper.column_attrs if p.key not in _SKIP_COLS)


def _get_rel_names(model: type) -> tuple[str, ...]:
    mapper = sa_inspect(model)
    return tuple(r.key for r in mapper.relationships)


def _cascade_children(model: type) -> list[tuple[str, str]]:
    """Return (child_table_name, fk_column_name) pairs with ON DELETE CASCADE."""
    meta = getattr(model, "metadata", None)
    table_name = getattr(model, "__tablename__", None)
    if not meta or not table_name:
        return []
    out: list[tuple[str, str]] = []
    for tbl in meta.tables.values():
        if tbl.name == table_name:
            continue
        for fk in tbl.foreign_keys:
            if fk.column.table.name == table_name and (fk.ondelete or "").upper() == "CASCADE":
                out.append((tbl.name, fk.parent.name))
    return out


def _ensure_utc(val: Any) -> Any:
    if isinstance(val, datetime) and val.tzinfo is None:
        return val.replace(tzinfo=timezone.utc)
    return val


def _doc_to_obj(model: type, doc: dict[str, Any]) -> Any:
    obj = model()
    pk_cols = _get_pk_cols(model)
    col_names = set(_get_col_names(model))
    for k, v in doc.items():
        if k == "_id":
            if len(pk_cols) == 1:
                set_committed_value(obj, pk_cols[0], str(v))
            continue
        if k in col_names:
            set_committed_value(obj, k, _ensure_utc(v))
    return obj


def _obj_to_doc(obj: Any, *, apply_defaults: bool = False, apply_onupdate: bool = False) -> dict[str, Any]:
    model = type(obj)
    pk_cols = _get_pk_cols(model)
    col_names = _get_col_names(model)
    defaults = _get_col_defaults(model) if apply_defaults else {}
    onupdates = _get_col_onupdates(model) if apply_onupdate else {}
    doc: dict[str, Any] = {}
    raw = obj.__dict__
    for name in col_names:
        val = raw.get(name)
        if val is None and name in defaults:
            val = defaults[name]
            set_committed_value(obj, name, val)
        if name in onupdates:
            try:
                val = onupdates[name](None)
            except TypeError:
                val = onupdates[name]()
            set_committed_value(obj, name, val)
        doc[name] = _norm_value(val)
    if len(pk_cols) == 1:
        pk_name = pk_cols[0]
        pk_val = doc.pop(pk_name, None)
        if not pk_val:
            pk_val = uid()
            set_committed_value(obj, pk_name, pk_val)
        doc["_id"] = str(pk_val)
    else:
        doc["_id"] = ":".join(str(doc.get(p, "")) for p in pk_cols)
    return doc


def _compile_expr(expr: Any, model: type) -> dict[str, Any]:
    """Compile a SQLAlchemy filter expression into a MongoDB query dict."""
    if expr is None:
        return {}
    if isinstance(expr, Grouping):
        return _compile_expr(expr.element, model)
    if isinstance(expr, BooleanClauseList):
        parts = [_compile_expr(c, model) for c in expr.clauses]
        parts = [p for p in parts if p]
        if not parts:
            return {}
        if len(parts) == 1:
            return parts[0]
        op = expr.operator
        if op is operators.or_:
            return {"$or": parts}
        return {"$and": parts}
    if isinstance(expr, UnaryExpression):
        inner = _compile_expr(expr.element, model)
        if expr.operator is operators.inv and inner:
            return {"$nor": [inner]}
        return inner
    if isinstance(expr, BinaryExpression):
        left = expr.left
        right = expr.right
        op = expr.operator

        # Handle func.lower(col) == value
        if isinstance(left, FunctionElement) and getattr(left, "name", "").lower() == "lower":
            inner_clauses = list(left.clauses)
            if inner_clauses:
                c_name = _col_name(inner_clauses[0])
                if c_name:
                    val = _extract_literal(right)
                    fk = _field_key(model, c_name)
                    if op is operators.eq and isinstance(val, str):
                        return {fk: {"$regex": f"^{re.escape(val)}$", "$options": "i"}}

        col = _col_name(left)
        if not col:
            # Handle literal == col flipped expressions
            col = _col_name(right)
            if not col:
                return {}
            val = _extract_literal(left)
        else:
            val = _extract_literal(right)

        fk = _field_key(model, col)

        # Normalize Python bool/None comparison
        if op is operators.is_:
            if val is None:
                return {fk: None}
            return {fk: val}
        if op is operators.is_not:
            if val is None:
                return {fk: {"$ne": None}}
            return {fk: {"$ne": val}}
        if op is operators.eq:
            return {fk: val}
        if op is operators.ne:
            return {fk: {"$ne": val}}
        if op is operators.lt:
            return {fk: {"$lt": val}}
        if op is operators.le:
            return {fk: {"$lte": val}}
        if op is operators.gt:
            return {fk: {"$gt": val}}
        if op is operators.ge:
            return {fk: {"$gte": val}}
        if op is operators.in_op:
            seq = val if isinstance(val, list) else list(val or [])
            return {fk: {"$in": seq}}
        if op is operators.not_in_op:
            seq = val if isinstance(val, list) else list(val or [])
            return {fk: {"$nin": seq}}
        if op is operators.ilike_op:
            return {fk: {"$regex": _like_to_regex(str(val or "")), "$options": "i"}}
        if op is operators.like_op:
            return {fk: {"$regex": _like_to_regex(str(val or ""))}}
        if op is operators.contains_op:
            return {fk: {"$regex": re.escape(str(val or "")), "$options": "i"}}

    return {}


def _doc_matches(doc: dict[str, Any], filt: dict[str, Any]) -> bool:
    """In-memory evaluator used for cross-collection join filters."""
    for k, cond in filt.items():
        if k == "$and":
            if not all(_doc_matches(doc, sub) for sub in cond):
                return False
            continue
        if k == "$or":
            if not any(_doc_matches(doc, sub) for sub in cond):
                return False
            continue
        if k == "$nor":
            if any(_doc_matches(doc, sub) for sub in cond):
                return False
            continue
        actual = doc.get(k)
        if isinstance(cond, dict):
            for op, target in cond.items():
                if op == "$ne" and actual == target:
                    return False
                if op == "$in" and actual not in target:
                    return False
                if op == "$nin" and actual in target:
                    return False
                if op == "$lt" and (actual is None or actual >= target):
                    return False
                if op == "$lte" and (actual is None or actual > target):
                    return False
                if op == "$gt" and (actual is None or actual <= target):
                    return False
                if op == "$gte" and (actual is None or actual < target):
                    return False
                if op == "$regex":
                    opts = re.IGNORECASE if "i" in str(cond.get("$options", "")) else 0
                    if actual is None or not re.search(target, str(actual), opts):
                        return False
        else:
            if actual != cond:
                return False
    return True


def _split_order_clause(clause: Any) -> tuple[str | None, int]:
    direction = 1
    inner = clause
    if isinstance(clause, UnaryExpression):
        if clause.modifier is operators.desc_op:
            direction = -1
        inner = clause.element
    elif isinstance(clause, Label):
        inner = clause.element
    return _col_name(inner), direction


@dataclass
class _JoinSpec:
    target_model: type
    left_col: str
    right_col: str


class MongoQuery:
    def __init__(self, session: "MongoSession", entities: tuple[Any, ...]):
        self._session = session
        self._entities = entities
        self._primary_model = _entity_model(entities[0])
        if self._primary_model is None:
            raise ValueError(f"Unsupported query entity: {entities[0]!r}")
        self._criteria: list[Any] = []
        self._filter_by: dict[str, Any] = {}
        self._order_by: list[tuple[str, int]] = []
        self._limit: int | None = None
        self._offset: int = 0
        self._joins: list[_JoinSpec] = []
        self._group_by: list[str] = []

    def options(self, *_opts: Any) -> "MongoQuery":
        return self

    def filter(self, *criteria: Any) -> "MongoQuery":
        for c in criteria:
            if c is not None:
                self._criteria.append(c)
        return self

    def filter_by(self, **kwargs: Any) -> "MongoQuery":
        self._filter_by.update(kwargs)
        return self

    def join(self, target: Any, onclause: Any = None) -> "MongoQuery":
        target_model = _entity_model(target)
        if target_model is None or not isinstance(onclause, BinaryExpression):
            return self
        l_col = _col_name(onclause.left)
        r_col = _col_name(onclause.right)
        l_mod = _entity_model(onclause.left)
        r_mod = _entity_model(onclause.right)
        if l_mod is target_model and r_col and l_col:
            self._joins.append(_JoinSpec(target_model, r_col, l_col))
        elif r_mod is target_model and l_col and r_col:
            self._joins.append(_JoinSpec(target_model, l_col, r_col))
        return self

    def outerjoin(self, target: Any, onclause: Any = None) -> "MongoQuery":
        return self.join(target, onclause)

    def group_by(self, *cols: Any) -> "MongoQuery":
        for c in cols:
            name = _col_name(c)
            if name:
                self._group_by.append(name)
        return self

    def order_by(self, *clauses: Any) -> "MongoQuery":
        for c in clauses:
            name, direction = _split_order_clause(c)
            if name:
                self._order_by.append((name, direction))
        return self

    def limit(self, n: int | None) -> "MongoQuery":
        self._limit = n
        return self

    def offset(self, n: int | None) -> "MongoQuery":
        self._offset = max(0, int(n or 0))
        return self

    def _build_mongo_filter_for_model(self, model: type) -> dict[str, Any]:
        parts: list[dict[str, Any]] = []
        for k, v in self._filter_by.items():
            fk = _field_key(model, k)
            parts.append({fk: _norm_value(v)})
        for c in self._criteria:
            c_mod = _criteria_model(c)
            if c_mod is not None and c_mod is not model and self._joins:
                continue
            compiled = _compile_expr(c, model)
            if compiled:
                parts.append(compiled)
        if not parts:
            return {}
        if len(parts) == 1:
            return parts[0]
        return {"$and": parts}

    def _build_mongo_sort(self, model: type) -> list[tuple[str, int]]:
        return [(_field_key(model, col), d) for col, d in self._order_by]

    def _is_count_only(self) -> bool:
        return (
            len(self._entities) == 1
            and isinstance(self._entities[0], FunctionElement)
            and getattr(self._entities[0], "name", "").lower() == "count"
        )

    def _is_group_count(self) -> bool:
        return (
            len(self._entities) == 2
            and bool(self._group_by)
            and isinstance(self._entities[1], FunctionElement)
            and getattr(self._entities[1], "name", "").lower() == "count"
        )

    def _execute_joined(self) -> list[Any]:
        # Flush pending writes inside current session before reading
        self._session._flush_dirty_if_needed()
        primary_col = self._session._db[self._primary_model.__tablename__]
        primary_filter = self._build_mongo_filter_for_model(self._primary_model)
        docs = list(primary_col.find(primary_filter))

        # Keep track of joined model -> doc for each matched row
        rows_state: list[dict[type, dict[str, Any]]] = [{self._primary_model: d} for d in docs]

        for j in self._joins:
            t_col = self._session._db[j.target_model.__tablename__]
            t_fk = _field_key(j.target_model, j.right_col)
            # Pre-filter criteria targeting this joined model
            t_parts: list[dict[str, Any]] = []
            for c in self._criteria:
                if _criteria_model(c) is j.target_model:
                    compiled = _compile_expr(c, j.target_model)
                    if compiled:
                        t_parts.append(compiled)
            t_filter: dict[str, Any] = t_parts[0] if len(t_parts) == 1 else ({"$and": t_parts} if t_parts else {})
            new_rows: list[dict[type, dict[str, Any]]] = []
            for rmap in rows_state:
                # Find any already-joined row holding j.left_col
                left_val = None
                for mod_k, d_k in rmap.items():
                    lk = _field_key(mod_k, j.left_col)
                    if lk in d_k:
                        left_val = d_k.get(lk)
                        break
                if left_val is None:
                    continue
                q = {t_fk: left_val}
                if t_filter:
                    q = {"$and": [q, t_filter]}
                matches = list(t_col.find(q))
                for mdoc in matches:
                    merged = dict(rmap)
                    merged[j.target_model] = mdoc
                    new_rows.append(merged)
            rows_state = new_rows

        # Sort in Python when order_by specified
        for col, direction in reversed(self._order_by):
            def _key(rmap: dict[type, dict[str, Any]], _c: str = col) -> Any:
                for mod_k, d_k in rmap.items():
                    fk = _field_key(mod_k, _c)
                    if fk in d_k and d_k[fk] is not None:
                        return d_k[fk]
                return ""
            rows_state.sort(key=_key, reverse=(direction == -1))

        if self._offset:
            rows_state = rows_state[self._offset:]
        if self._limit is not None:
            rows_state = rows_state[: self._limit]

        results: list[Any] = []
        for rmap in rows_state:
            if len(self._entities) == 1:
                ent = self._entities[0]
                mod = _entity_model(ent)
                if isinstance(ent, InstrumentedAttribute) and mod in rmap:
                    fk = _field_key(mod, ent.key)
                    results.append((rmap[mod].get(fk),))
                elif mod in rmap:
                    results.append(self._session._hydrate_doc(mod, rmap[mod]))
            else:
                tup = []
                for ent in self._entities:
                    mod = _entity_model(ent)
                    if mod in rmap:
                        if isinstance(ent, InstrumentedAttribute):
                            tup.append(rmap[mod].get(_field_key(mod, ent.key)))
                        else:
                            tup.append(self._session._hydrate_doc(mod, rmap[mod]))
                    else:
                        tup.append(None)
                results.append(tuple(tup))
        return results

    def all(self) -> list[Any]:
        if self._joins:
            return self._execute_joined()

        self._session._flush_dirty_if_needed()
        model = self._primary_model
        coll = self._session._db[model.__tablename__]
        filt = self._build_mongo_filter_for_model(model)

        if self._is_group_count():
            key_col = _field_key(model, self._group_by[0])
            pipeline = []
            if filt:
                pipeline.append({"$match": filt})
            pipeline.append({"$group": {"_id": f"${key_col}", "cnt": {"$sum": 1}}})
            return [(row["_id"], row["cnt"]) for row in coll.aggregate(pipeline)]

        if self._is_count_only():
            return [(coll.count_documents(filt),)]

        cursor = coll.find(filt)
        sort_spec = self._build_mongo_sort(model)
        if sort_spec:
            cursor = cursor.sort(sort_spec)
        if self._offset:
            cursor = cursor.skip(self._offset)
        if self._limit is not None:
            cursor = cursor.limit(self._limit)
        docs = list(cursor)

        if len(self._entities) == 1 and isinstance(self._entities[0], InstrumentedAttribute):
            fk = _field_key(model, self._entities[0].key)
            return [(d.get(fk),) for d in docs]

        return [self._session._hydrate_doc(model, d) for d in docs]

    def first(self) -> Any:
        prev = self._limit
        self._limit = 1
        rows = self.all()
        self._limit = prev
        return rows[0] if rows else None

    def one(self) -> Any:
        rows = self.all()
        if not rows:
            raise LookupError("No row found for one()")
        return rows[0]

    def one_or_none(self) -> Any:
        return self.first()

    def scalar(self) -> Any:
        row = self.first()
        if row is None:
            return None
        if isinstance(row, tuple):
            return row[0]
        return row

    def count(self) -> int:
        if self._joins:
            return len(self._execute_joined())
        self._session._flush_dirty_if_needed()
        coll = self._session._db[self._primary_model.__tablename__]
        filt = self._build_mongo_filter_for_model(self._primary_model)
        return int(coll.count_documents(filt))

    def delete(self, synchronize_session: Any = False) -> int:  # noqa: ARG002
        self._session._flush_dirty_if_needed()
        coll = self._session._db[self._primary_model.__tablename__]
        filt = self._build_mongo_filter_for_model(self._primary_model)
        res = coll.delete_many(filt)
        return int(res.deleted_count)

    def update(self, values: dict[Any, Any], synchronize_session: Any = False) -> int:  # noqa: ARG002
        self._session._flush_dirty_if_needed()
        coll = self._session._db[self._primary_model.__tablename__]
        filt = self._build_mongo_filter_for_model(self._primary_model)
        updates: dict[str, Any] = {}
        for k, v in values.items():
            name = _col_name(k) if not isinstance(k, str) else k
            if name:
                updates[name] = _norm_value(v)
        res = coll.update_many(filt, {"$set": updates})
        # Refresh any cached matching objects in session identity map
        table_name = self._primary_model.__tablename__
        for (tname, _oid), (obj, snap) in list(self._session._identity.items()):
            if tname == table_name and _doc_matches(snap, filt):
                for uk, uv in updates.items():
                    set_committed_value(obj, uk, _ensure_utc(uv))
                    snap[uk] = uv
        return int(res.modified_count)


def _criteria_model(expr: Any) -> type | None:
    if isinstance(expr, Grouping):
        return _criteria_model(expr.element)
    if isinstance(expr, BinaryExpression):
        return _entity_model(expr.left) or _entity_model(expr.right)
    if isinstance(expr, UnaryExpression):
        return _criteria_model(expr.element)
    return None


class MongoSession:
    """SQLAlchemy-compatible unit-of-work session backed 100% by MongoDB Atlas."""

    def __init__(self, mongo_db: Database):
        self._db = mongo_db
        self._identity: dict[tuple[str, str], tuple[Any, dict[str, Any]]] = {}
        self._new: list[Any] = []
        self._deleted: list[Any] = []

    def get_bind(self) -> _MongoBind:
        return _MongoBind()

    def execute(self, statement: Any, params: dict[str, Any] | None = None) -> _FakeResultRow:  # noqa: ARG002
        stmt_text = str(statement).strip().lower()
        if "select 1" in stmt_text or "current_database" in stmt_text:
            self._db.command("ping")
            return _FakeResultRow({"database_name": self._db.name, "schema_name": "mongodb-atlas"})
        raise NotImplementedError(f"Raw SQL execute not supported on MongoDB: {stmt_text[:80]}")

    def _hydrate_doc(self, model: type, doc: dict[str, Any]) -> Any:
        key = (model.__tablename__, str(doc["_id"]))
        if key in self._identity:
            obj = self._identity[key][0]
            self._hydrate_relationships(obj)
            return obj
        obj = _doc_to_obj(model, doc)
        self._identity[key] = (obj, deepcopy(doc))
        self._hydrate_relationships(obj)
        return obj

    def _hydrate_relationships(self, obj: Any) -> None:
        """Populate the 7 ORM relationships cleanly from MongoDB."""
        tname = getattr(type(obj), "__tablename__", "")
        raw = obj.__dict__

        if tname == "user_roles":
            rid = raw.get("role_id")
            if rid and "role" not in raw:
                from app.models.entities import Role
                doc = self._db.roles.find_one({"_id": str(rid)})
                raw["role"] = self._hydrate_doc(Role, doc) if doc else None

        elif tname == "user_skills":
            sid = raw.get("skill_id")
            if sid and "skill" not in raw:
                from app.models.entities import Skill
                doc = self._db.skills.find_one({"_id": str(sid)})
                raw["skill"] = self._hydrate_doc(Skill, doc) if doc else None

        elif tname == "organization_members":
            oid = raw.get("organization_id")
            if oid and "organization" not in raw:
                from app.models.entities import Organization
                doc = self._db.organizations.find_one({"_id": str(oid)})
                raw["organization"] = self._hydrate_doc(Organization, doc) if doc else None

        elif tname == "jobs":
            from app.models.entities import JobApplicationQuestion, JobSkill, JobSource, Organization
            jid = raw.get("id")
            oid = raw.get("organization_id")
            src_id = raw.get("source_id")
            if oid and "organization" not in raw:
                doc = self._db.organizations.find_one({"_id": str(oid)})
                raw["organization"] = self._hydrate_doc(Organization, doc) if doc else None
            if src_id and "source" not in raw:
                doc = self._db.job_sources.find_one({"_id": str(src_id)})
                raw["source"] = self._hydrate_doc(JobSource, doc) if doc else None
            elif "source" not in raw:
                raw["source"] = None
            if jid and "skills" not in raw:
                sdocs = list(self._db.job_skills.find({"job_id": str(jid)}))
                raw["skills"] = [self._hydrate_doc(JobSkill, d) for d in sdocs]
            if jid and "custom_questions" not in raw:
                qdocs = list(self._db.job_application_questions.find({"job_id": str(jid)}).sort("display_order", 1))
                raw["custom_questions"] = [self._hydrate_doc(JobApplicationQuestion, d) for d in qdocs]

    def get(self, model: type, ident: Any) -> Any:
        if ident is None:
            return None
        self._flush_dirty_if_needed()
        ident_str = str(ident)
        key = (model.__tablename__, ident_str)
        if key in self._identity:
            obj = self._identity[key][0]
            self._hydrate_relationships(obj)
            return obj
        # Also check pending new objects not yet flushed
        for nobj in self._new:
            if type(nobj) is model:
                pk_cols = _get_pk_cols(model)
                if len(pk_cols) == 1 and str(nobj.__dict__.get(pk_cols[0], "")) == ident_str:
                    return nobj
        doc = self._db[model.__tablename__].find_one({"_id": ident_str})
        if not doc:
            return None
        return self._hydrate_doc(model, doc)

    def query(self, *entities: Any) -> MongoQuery:
        return MongoQuery(self, entities)

    def add(self, obj: Any) -> None:
        if obj not in self._new:
            model = type(obj)
            pk_cols = _get_pk_cols(model)
            defaults = _get_col_defaults(model)
            for k, v in defaults.items():
                if obj.__dict__.get(k) is None:
                    set_committed_value(obj, k, v)
            if len(pk_cols) == 1 and not obj.__dict__.get(pk_cols[0]):
                set_committed_value(obj, pk_cols[0], uid())
            self._new.append(obj)

    def add_all(self, objs: list[Any] | tuple[Any, ...]) -> None:
        for obj in objs:
            self.add(obj)

    def delete(self, obj: Any) -> None:
        if obj in self._new:
            self._new.remove(obj)
            return
        if obj not in self._deleted:
            self._deleted.append(obj)

    def _flush_dirty_if_needed(self) -> None:
        if self._new or self._deleted:
            self.flush()

    def _persist_new(self, obj: Any) -> None:
        model = type(obj)
        doc = _obj_to_doc(obj, apply_defaults=True, apply_onupdate=False)
        try:
            self._db[model.__tablename__].insert_one(doc)
        except DuplicateKeyError as exc:
            raise IntegrityError("INSERT", doc, exc) from exc
        key = (model.__tablename__, str(doc["_id"]))
        self._identity[key] = (obj, deepcopy(doc))

    def _persist_dirty(self) -> None:
        for (tname, oid), (obj, snap) in list(self._identity.items()):
            if obj in self._deleted:
                continue
            current = _obj_to_doc(obj, apply_defaults=False, apply_onupdate=False)
            changed = {k: v for k, v in current.items() if k != "_id" and snap.get(k) != v}
            if changed:
                onupdates = _get_col_onupdates(type(obj))
                for col, fn in onupdates.items():
                    try:
                        val = fn(None)
                    except TypeError:
                        val = fn()
                    changed[col] = _norm_value(val)
                    set_committed_value(obj, col, val)
                self._db[tname].update_one({"_id": oid}, {"$set": changed})
                snap.update(changed)

    def _cascade_delete_table(self, table_name: str, oid: str, seen: set[tuple[str, str]]) -> None:
        if (table_name, oid) in seen:
            return
        seen.add((table_name, oid))
        from app.core.database import Base
        meta = Base.metadata
        for tbl in meta.tables.values():
            if tbl.name == table_name:
                continue
            for fk in tbl.foreign_keys:
                if fk.column.table.name == table_name and (fk.ondelete or "").upper() == "CASCADE":
                    child_docs = list(self._db[tbl.name].find({fk.parent.name: oid}, {"_id": 1}))
                    for cd in child_docs:
                        self._cascade_delete_table(tbl.name, str(cd["_id"]), seen)
                    if child_docs:
                        self._db[tbl.name].delete_many({fk.parent.name: oid})

    def _persist_deleted(self, obj: Any) -> None:
        model = type(obj)
        tname = model.__tablename__
        pk_cols = _get_pk_cols(model)
        if len(pk_cols) == 1:
            oid = str(obj.__dict__.get(pk_cols[0], ""))
        else:
            oid = ":".join(str(obj.__dict__.get(p, "")) for p in pk_cols)
        if oid:
            self._cascade_delete_table(tname, oid, set())
            self._db[tname].delete_one({"_id": oid})
            self._identity.pop((tname, oid), None)

    def flush(self) -> None:
        to_insert = list(self._new)
        self._new.clear()
        for obj in to_insert:
            self._persist_new(obj)
        self._persist_dirty()
        to_delete = list(self._deleted)
        self._deleted.clear()
        for obj in to_delete:
            self._persist_deleted(obj)

    def commit(self) -> None:
        self.flush()

    def rollback(self) -> None:
        self._new.clear()
        self._deleted.clear()
        # Revert in-memory identity objects to their last committed snapshots
        for (_tname, _oid), (obj, snap) in self._identity.items():
            model = type(obj)
            pk_cols = _get_pk_cols(model)
            col_names = set(_get_col_names(model))
            for k, v in snap.items():
                if k == "_id" and len(pk_cols) == 1:
                    set_committed_value(obj, pk_cols[0], str(v))
                elif k in col_names:
                    set_committed_value(obj, k, _ensure_utc(v))

    def refresh(self, obj: Any) -> None:
        model = type(obj)
        pk_cols = _get_pk_cols(model)
        oid = str(obj.__dict__.get(pk_cols[0], "")) if len(pk_cols) == 1 else ""
        if not oid:
            return
        doc = self._db[model.__tablename__].find_one({"_id": oid})
        if doc:
            col_names = set(_get_col_names(model))
            for k, v in doc.items():
                if k == "_id" and len(pk_cols) == 1:
                    set_committed_value(obj, pk_cols[0], str(v))
                elif k in col_names:
                    set_committed_value(obj, k, _ensure_utc(v))
            self._identity[(model.__tablename__, oid)] = (obj, deepcopy(doc))
            self._hydrate_relationships(obj)

    def close(self) -> None:
        self._new.clear()
        self._deleted.clear()
        self._identity.clear()

    def __enter__(self) -> "MongoSession":
        return self

    def __exit__(self, exc_type: Any, _exc: Any, _tb: Any) -> None:
        if exc_type is not None:
            self.rollback()
        self.close()
