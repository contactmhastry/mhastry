from __future__ import annotations

import re
from math import isfinite, sqrt
from typing import Sequence

from app.integrations.gemini import gemini_embed
from app.services.ats import _candidate_evidence_text


# =====================================================
# COSINE SIMILARITY
# =====================================================

def cosine_similarity(
    vector_a: Sequence[float],
    vector_b: Sequence[float],
) -> float:

    if not vector_a or len(vector_a) != len(vector_b):
        raise ValueError("Invalid embedding dimensions.")

    if not all(isfinite(v) for v in (*vector_a, *vector_b)):
        raise ValueError("Embeddings contain invalid values.")

    dot_product = sum(
        a * b for a, b in zip(vector_a, vector_b)
    )

    magnitude_a = sqrt(sum(a * a for a in vector_a))
    magnitude_b = sqrt(sum(b * b for b in vector_b))

    if magnitude_a == 0 or magnitude_b == 0:
        raise ValueError("Embedding vector has zero magnitude.")

    similarity = dot_product / (
        magnitude_a * magnitude_b
    )

    return max(-1.0, min(1.0, similarity))


# =====================================================
# SEMANTIC SCORE
# =====================================================

def semantic_match_score(
    job_embedding: Sequence[float],
    resume_embedding: Sequence[float],
) -> int:

    similarity = cosine_similarity(
        job_embedding,
        resume_embedding,
    )

    return round(max(0.0, similarity) * 100)


# =====================================================
# RESUME TEXT PREPARATION
# =====================================================

ALLOWED_SECTIONS = {
    "summary",
    "professional summary",
    "career objective",
    "skills",
    "technical skills",
    "core competencies",
    "experience",
    "work experience",
    "professional experience",
    "internships",
    "internship experience",
    "projects",
    "academic projects",
    "personal projects",
    "certifications",
}

EXCLUDED_SECTIONS = {
    "education",
    "personal details",
    "personal information",
    "contact",
    "contact information",
    "references",
    "interests",
    "hobbies",
    "declaration",
}

SENSITIVE_PATTERN = re.compile(
    r"\b(date of birth|gender|religion|caste|"
    r"marital status|nationality|home address)\b",
    re.IGNORECASE,
)


def prepare_semantic_resume_text(
    resume_text: str,
) -> str:

    resume_text = _candidate_evidence_text(
        resume_text or ""
    )

    selected_lines: list[str] = []
    include_section = False

    for line in resume_text.splitlines():

        clean = line.strip().lstrip("#").strip()

        if not clean:
            continue

        heading, separator, content = clean.partition(":")
        normalized_heading = heading.strip().casefold()

        if normalized_heading in ALLOWED_SECTIONS:
            include_section = True
            clean = content.strip() if separator else ""

        elif normalized_heading in EXCLUDED_SECTIONS:
            include_section = False
            continue

        if not include_section or not clean:
            continue

        if SENSITIVE_PATTERN.search(clean):
            continue

        # Remove email addresses.
        clean = re.sub(
            r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}",
            "[EMAIL REMOVED]",
            clean,
        )

        # Remove URLs.
        clean = re.sub(
            r"https?://\S+",
            "[URL REMOVED]",
            clean,
            flags=re.IGNORECASE,
        )

        # Remove common phone number formats.
        clean = re.sub(
            r"(?<!\w)(?:\+?\d[\d ().-]{8,}\d)(?!\w)",
            "[PHONE REMOVED]",
            clean,
        )

        selected_lines.append(clean)

    return "\n".join(selected_lines)[:6000]


# =====================================================
# GENERATE EMBEDDINGS
# =====================================================

def generate_embedding(text: str) -> list[float]:

    if not text or not text.strip():
        raise ValueError("Cannot embed empty text.")

    vectors = gemini_embed(
        [text.strip()],
        timeout=10.0,
    )

    if len(vectors) != 1 or not vectors[0]:
        raise ValueError("Invalid embedding response.")

    vector = vectors[0]

    if not all(isfinite(value) for value in vector):
        raise ValueError("Embedding contains invalid values.")

    return vector


# =====================================================
# COMPARE EMBEDDINGS
# =====================================================

def compare_embeddings(
    job_embedding: list[float],
    resume_embedding: list[float],
) -> dict:

    return {
        "status": "completed",
        "score": semantic_match_score(
            job_embedding,
            resume_embedding,
        ),
    }