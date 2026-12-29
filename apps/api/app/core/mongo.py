"""MongoDB Atlas connection manager, health check, and index bootstrap."""
from __future__ import annotations

import logging
import threading
import uuid
from datetime import datetime, timezone
from typing import Any

from pymongo import ASCENDING, DESCENDING, MongoClient, TEXT
from pymongo.database import Database

from app.core.config import settings

logger = logging.getLogger("mastry.mongo")

_lock = threading.Lock()
_client: MongoClient | None = None


def uid() -> str:
    return str(uuid.uuid4())


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def mongo_configured() -> bool:
    return bool((settings.mongodb_uri or "").strip())


def get_mongo_client() -> MongoClient:
    """Return a singleton MongoClient configured from MONGODB_URI."""
    global _client
    if _client is not None:
        return _client
    uri = (settings.mongodb_uri or "").strip().strip('"').strip("'")
    if not uri:
        raise RuntimeError(
            "MONGODB_URI is not configured. Add your MongoDB Atlas connection string to .env."
        )
    with _lock:
        if _client is None:
            _client = MongoClient(
                uri,
                serverSelectionTimeoutMS=8000,
                connectTimeoutMS=8000,
                retryWrites=True,
                uuidRepresentation="standard",
            )
    return _client


def get_mongo_db() -> Database:
    """Return the active MongoDB database instance."""
    client = get_mongo_client()
    db_name = (settings.mongodb_db_name or "mhastry").strip()
    return client[db_name]


def ping_mongo() -> dict[str, Any]:
    """Check MongoDB Atlas connectivity for /health."""
    if not mongo_configured():
        return {"connected": False, "backend": "mongodb", "reason": "MONGODB_URI not configured"}
    try:
        db = get_mongo_db()
        db.command("ping")
        return {
            "connected": True,
            "backend": "mongodb",
            "target": "mongodb-atlas",
            "database_name": db.name,
        }
    except Exception as exc:  # noqa: BLE001
        logger.warning("MongoDB ping failed: %s", exc)
        return {"connected": False, "backend": "mongodb", "error": type(exc).__name__}


def serialize_doc(doc: dict[str, Any] | None) -> dict[str, Any] | None:
    """Convert a Mongo document into JSON-safe dict with string `id` field."""
    if doc is None:
        return None
    out: dict[str, Any] = {}
    for k, v in doc.items():
        if k == "_id":
            out["id"] = str(v)
        elif isinstance(v, datetime):
            out[k] = v.isoformat()
        else:
            out[k] = v
    return out


def ensure_mongo_indexes(db: Database | None = None) -> None:
    """Create unique, lookup, and full-text indexes idempotently."""
    target = db if db is not None else get_mongo_db()

    # Identity & auth
    target.profiles.create_index([("email", ASCENDING)], unique=True)
    target.user_roles.create_index([("user_id", ASCENDING), ("role_id", ASCENDING)], unique=True)
    target.roles.create_index([("name", ASCENDING)], unique=True)
    target.otp_verifications.create_index([("email", ASCENDING), ("purpose", ASCENDING), ("created_at", DESCENDING)])
    target.user_sessions.create_index([("token_jti", ASCENDING)], unique=True)
    target.user_sessions.create_index([("user_id", ASCENDING)])

    # Organizations & hiring
    target.organizations.create_index([("slug", ASCENDING)], unique=True)
    target.organization_members.create_index([("organization_id", ASCENDING), ("user_id", ASCENDING)], unique=True)
    target.organization_members.create_index([("user_id", ASCENDING)])

    # Marketplace: jobs & opportunities
    target.jobs.create_index([("slug", ASCENDING)], unique=True)
    target.jobs.create_index([("status", ASCENDING), ("verification_status", ASCENDING), ("created_at", DESCENDING)])
    target.jobs.create_index([("organization_id", ASCENDING)])
    target.jobs.create_index([("title", TEXT), ("description", TEXT)])
    target.job_skills.create_index([("job_id", ASCENDING), ("skill_name", ASCENDING)], unique=True)
    target.job_application_questions.create_index([("job_id", ASCENDING), ("display_order", ASCENDING)])
    target.saved_jobs.create_index([("user_id", ASCENDING), ("job_id", ASCENDING)], unique=True)

    target.opportunities.create_index([("slug", ASCENDING)], unique=True)
    target.opportunities.create_index([("category", ASCENDING), ("published", ASCENDING), ("created_at", DESCENDING)])
    target.opportunities.create_index([("organization_id", ASCENDING)])
    target.opportunity_applications.create_index([("opportunity_id", ASCENDING), ("user_id", ASCENDING)], unique=True)
    target.opportunity_applications.create_index([("user_id", ASCENDING), ("created_at", DESCENDING)])

    # Applications & resumes
    target.applications.create_index([("job_id", ASCENDING), ("user_id", ASCENDING)], unique=True)
    target.applications.create_index([("user_id", ASCENDING), ("submitted_at", DESCENDING)])
    target.applications.create_index([("job_id", ASCENDING), ("status", ASCENDING)])
    target.application_events.create_index([("application_id", ASCENDING), ("created_at", DESCENDING)])
    target.interviews.create_index([("application_id", ASCENDING)])
    target.resumes.create_index([("user_id", ASCENDING), ("created_at", DESCENDING)])
    target.resume_versions.create_index([("user_id", ASCENDING), ("created_at", DESCENDING)])

    # Notifications & community
    target.notifications.create_index([("user_id", ASCENDING), ("created_at", DESCENDING)])
    target.notifications.create_index([("user_id", ASCENDING), ("read", ASCENDING)])
    target.messages.create_index([("channel_id", ASCENDING), ("created_at", DESCENDING)])
    target.messages.create_index([("conversation_id", ASCENDING), ("created_at", DESCENDING)])
    target.direct_conversation_members.create_index([("conversation_id", ASCENDING), ("user_id", ASCENDING)], unique=True)
    target.direct_conversation_members.create_index([("user_id", ASCENDING)])

    # AI workspace & RAG
    target.ai_conversations.create_index([("user_id", ASCENDING), ("updated_at", DESCENDING)])
    target.ai_messages.create_index([("conversation_id", ASCENDING), ("created_at", ASCENDING)])
    target.rag_documents.create_index([("status", ASCENDING)])
    target.rag_chunks.create_index([("document_id", ASCENDING)])

    logger.info("MongoDB indexes ensured on database '%s'", target.name)
