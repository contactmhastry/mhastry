from __future__ import annotations

import re
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from sqlalchemy.orm import Session
from fastapi import HTTPException
from app.models.entities import (
    Job,
    JobSkill,
    Profile,
    Resume,
    ResumeAnalysis,
    ResumeFact,
    ResumeVersion,
    StudentProfile,
    UserSkill,
)


# Conservative, versioned lexical baseline. This is not a hiring decision.
SKILL_ALIASES: dict[str, tuple[str, ...]] = {
    "JavaScript": ("JavaScript", "JS"),
    "TypeScript": ("TypeScript", "TS"),
    "Node.js": ("Node.js", "NodeJS", "Node JS"),
    "Express": ("Express", "Express.js", "ExpressJS"),
    "React": ("React", "React.js", "ReactJS"),
    "Next.js": ("Next.js", "NextJS", "Next JS"),
    "PostgreSQL": ("PostgreSQL", "Postgres"),
    "Machine Learning": ("Machine Learning", "ML"),
    "Power BI": ("Power BI", "PowerBI"),
    "C++": ("C++", "CPP"),
    "C#": ("C#", "C Sharp"),
    "REST API": ("REST API", "REST APIs", "RESTful API", "RESTful APIs"),
}
KNOWN_SKILLS = (
    "Python", "FastAPI", "React", "Next.js", "TypeScript", "JavaScript", "SQL", "PostgreSQL",
    "Supabase", "Tailwind", "Machine Learning", "LangGraph", "AI", "Docker", "Git", "Java",
    "Node.js", "Express", "C++", "C#", "Pandas", "TensorFlow", "PyTorch", "Excel", "Power BI",
    "Figma", "Embedded C", "Verilog", "MATLAB", "AutoCAD", "SolidWorks", "PCB Design",
    "PLC/SCADA", "IoT", "Financial Modeling", "Valuation", "Tally", "Product Strategy",
    "Market Research", "Bioinformatics", "Clinical Trials", "PCR", "Pharmacovigilance",
    "User Research", "SEO", "REST API", "Kubernetes", "Redis", "AWS", "Linux",
)
STOP_WORDS = {
    "the", "and", "for", "with", "will", "this", "that", "from", "your", "build", "work",
    "you", "our", "are", "have", "role", "job", "candidate", "required", "preferred",
    "looking", "including", "using", "must", "should", "ability", "about", "their",
    "experience", "skills", "years", "strong", "excellent", "good", "knowledge",
}


def _normalize(value: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def _aliases(skill: str) -> tuple[str, ...]:
    normalized = _normalize(skill)
    for canonical, variants in SKILL_ALIASES.items():
        if normalized in {_normalize(v) for v in (canonical, *variants)}:
            return variants
    return (skill,)


def _canonical(skill: str) -> str:
    normalized = _normalize(skill)
    for canonical, variants in SKILL_ALIASES.items():
        if normalized in {_normalize(v) for v in (canonical, *variants)}:
            return _normalize(canonical)
    return normalized


def _contains_skill(text: str, skill: str) -> bool:
    normalized = _normalize(text)
    return any(
        bool(re.search(r"(?<![\w+#])" + re.escape(_normalize(alias)) + r"(?![\w+#])", normalized))
        for alias in _aliases(skill)
        if alias.strip()
    )


def _candidate_evidence_text(text: str) -> str:
    """Do not score generated target-JD text or the missing-keyword report."""
    marker = re.search(
        r"(?im)^##\s+Verified Candidate Record \(Preserved from Default Resume:[^\n]*\)\s*$",
        text,
    )
    if marker:
        text = text[marker.end():]
    return re.split(r"(?im)^###\s+MHAstry Fact-Preservation & Gap Review\s*$", text, maxsplit=1)[0].strip()


def _evidence_lines(text: str, skill: str) -> list[str]:
    # Return exact source lines, not invented explanations.
    return [line.strip() for line in text.splitlines() if line.strip() and _contains_skill(line, skill)][:3]


def _positive_evidence_lines(text: str, skill: str) -> list[str]:
    # Avoid clear statements of absence or future aspiration. Ambiguous lines
    # are left for human review rather than granting positive skill credit.
    excluded = re.compile(
        r"\b(?:no experience|not familiar|not proficient|never used|lack of|"
        r"want to learn|plan to learn|will learn|missing skills|skills to learn)\b",
        re.IGNORECASE,
    )
    return [line for line in _evidence_lines(text, skill) if not excluded.search(line)]


def assess_resume_document(raw_text: str) -> dict[str, Any]:
    """Heuristic quality check, not a judgement of the candidate's ability."""
    text = _candidate_evidence_text(raw_text or "")
    words = re.findall(r"\b[\w+#]{2,}\b", text)
    if len(words) < 8 or len(re.findall(r"[A-Za-z]", text)) < 25:
        return {"status": "unreadable", "scorable": False,
                "message": "No sufficient readable resume text. Please upload a text-based PDF or DOCX."}
    sections = set()
    patterns = {
        "experience": r"(?im)^\s*(?:[#*•-]+\s*)?(?:work experience|professional experience|employment history|experience|internships?)\s*(?::|$)",
        "education": r"(?im)^\s*(?:[#*•-]+\s*)?(?:education|academic qualifications|qualifications|academic background)\s*(?::|$)",
        "skills": r"(?im)^\s*(?:[#*•-]+\s*)?(?:technical skills|core skills|skills|competencies)\s*(?::|$)",
        "projects": r"(?im)^\s*(?:[#*•-]+\s*)?(?:projects|personal projects|academic projects|portfolio)\s*(?::|$)",
        "summary": r"(?im)^\s*(?:[#*•-]+\s*)?(?:summary|professional summary|career objective|objective|profile)\s*(?::|$)",
        "certifications": r"(?im)^\s*(?:[#*•-]+\s*)?(?:certifications|licenses|achievements)\s*(?::|$)",
    }
    for name, pattern in patterns.items():
        if re.search(pattern, text):
            sections.add(name)
    email_or_contact = bool(re.search(r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|\b(?:linkedin\.com/in/|github\.com/)", text, flags=re.I))
    education_signal = bool(re.search(r"\b(?:b\.tech|bachelor|master(?:'s)?|b\.sc|m\.sc|mba|diploma|degree|cgpa|phd)\b", text, re.I))
    career_signal = bool(re.search(r"\b(?:internship|intern|engineer|developer|analyst|manager|designer|technician|consultant|worked|employed)\b", text, re.I))
    dated = bool(re.search(r"\b(?:19|20)\d{2}\b", text))
    known_skill = any(_contains_skill(text, skill) for skill in KNOWN_SKILLS)
    plausible = (
        len(sections) >= 2 and (education_signal or career_signal or known_skill or dated)
        or "skills" in sections and known_skill and (email_or_contact or career_signal)
        or email_or_contact and (education_signal or career_signal) and (dated or known_skill or len(sections) >= 1)
    )
    if not plausible:
        return {"status": "review_required", "scorable": False,
                "message": "This document could not be confidently identified as a resume. Please review or upload a valid resume.",
                "sections": sorted(sections)}
    return {"status": "readable", "scorable": True, "message": "Resume-like text detected.", "sections": sorted(sections)}


def extract_document_text(path: Path, extension: str) -> str:
    try:
        if extension == ".txt":
            return path.read_text(encoding="utf-8", errors="ignore")
        if extension == ".pdf":
            import fitz
            with fitz.open(path) as doc:
                return "\n".join(str(page.get_text(sort=True)) for page in doc)
        if extension == ".docx":
            from docx import Document
            doc = Document(str(path))
            lines = [p.text for p in doc.paragraphs]
            for table in doc.tables:
                for row in table.rows:
                    lines.extend(cell.text for cell in row.cells)
            return "\n".join(lines)
    except Exception:
        return ""
    return ""


def extract_resume_facts(raw_text: str) -> list[dict[str, Any]]:
    facts: list[dict[str, Any]] = []
    for skill in KNOWN_SKILLS:
        lines = _positive_evidence_lines(raw_text, skill)
        if lines:
            facts.append({"fact_type": "skill", "fact_text": skill,
                          "structured_json": {"skill": skill, "evidence": lines}})
    for line in raw_text.splitlines():
        clean = line.strip()
        if not clean:
            continue
        if re.search(r"\b(?:b\.tech|b\.e|mca|b\.sc|cgpa|university|college)\b", clean, re.I):
            facts.append({"fact_type": "education", "fact_text": clean[:240], "structured_json": {}})
        elif clean.startswith(("-", "•")):
            facts.append({"fact_type": "project", "fact_text": clean.lstrip("-• ").strip()[:280], "structured_json": {}})
    return facts


def calculate_job_match_score(
    resume_text: str,
    job: Job,
    student: StudentProfile | None = None,
    user_skills: list[str] | None = None,
) -> dict[str, Any]:
    text = _candidate_evidence_text(resume_text or "")
    quality = assess_resume_document(text)
    jd = f"{job.title or ''} {job.description or ''} {getattr(job, 'responsibilities', '') or ''}"
    job_skills = getattr(job, "skills", []) or []
    required = [s.skill_name for s in job_skills if s.is_required] or [s.skill_name for s in job_skills]
    if not required:
        required = [skill for skill in KNOWN_SKILLS if _contains_skill(jd, skill)]
    unique: dict[str, str] = {}
    for skill in required:
        if skill and skill.strip():
            unique.setdefault(_canonical(skill), skill.strip())
    required = list(unique.values())
    evidence = {skill: _positive_evidence_lines(text, skill) for skill in required}
    matched = [skill for skill in required if evidence[skill]]
    missing = [skill for skill in required if not evidence[skill]]
    skill_pct = round(100 * len(matched) / len(required)) if required else 0
    desc_tokens = {
        token for token in re.findall(r"\b[a-z][a-z0-9+#.]{2,}\b", _normalize(jd))
        if token not in STOP_WORDS
    }
    resume_tokens = set(re.findall(r"\b[a-z][a-z0-9+#.]{2,}\b", _normalize(text)))
    kw_pct = round(100 * len(desc_tokens & resume_tokens) / len(desc_tokens)) if desc_tokens else 0
    # Skill evidence takes priority. Do not reward length, headings, location,
    # profile claims not present in the resume, or repeated keywords.
    score = round(skill_pct * 0.70 + kw_pct * 0.30) if required else kw_pct
    scorable = quality["scorable"] and bool(required or desc_tokens)

    eligibility_reasons: list[str] = []
    failed = False
    unknown = False
    years = getattr(job, "graduation_years", None) or []
    if years:
        year = getattr(student, "graduation_year", None)
        if year is None:
            unknown = True
            eligibility_reasons.append("Graduation year is unknown; recruiter review required.")
        elif year not in years:
            failed = True
            eligibility_reasons.append(f"Graduation year {year} not in {years}")
    min_cgpa = (getattr(job, "eligibility_rules", None) or {}).get("min_cgpa")
    if min_cgpa is not None:
        cgpa = getattr(student, "cgpa", None)
        try:
            if cgpa is None:
                raise ValueError
            if float(cgpa) < float(min_cgpa):
                failed = True
                eligibility_reasons.append(f"CGPA {cgpa} below minimum {min_cgpa}")
        except (TypeError, ValueError):
            unknown = True
            eligibility_reasons.append("CGPA is unknown or invalid; recruiter review required.")
    if not eligibility_reasons:
        eligibility_reasons.append("No configured graduation-year or CGPA gate failed.")
    status = "fail" if failed else "unknown" if unknown else "pass"
    label = ("Strong match" if score >= 75 else "Moderate match" if score >= 55 else "Needs tailoring")
    if not scorable:
        label = "Review required"
    return {
        # Keep numeric compatibility until legacy database/API consumers
        # are migrated. The scorable flag MUST be checked before displaying
        # this number or using it for a candidate recommendation.
        "score": max(0, min(100, score)) if scorable else 0,
        "scorable": scorable,
        "score_status": "scored" if scorable else quality["status"] if not quality["scorable"] else "requirements_missing",
        "document_validation": quality,
        "label": label,
        "matched_keywords": matched if scorable else [],
        "missing_keywords": missing if scorable else [],
        "evidence": {skill: evidence[skill] for skill in matched} if scorable else {},
        "eligibility_passed": status == "pass" and scorable,
        "eligibility_status": status,
        "eligibility_reasons": eligibility_reasons,
        "breakdown": {
            "required_skill_match": skill_pct if scorable else None,
            "job_keyword_coverage": kw_pct if scorable else None,
        },
    }


def resolve_default_resume(user_id: str, db: Session, resume_id: str | None = None) -> Resume | None:
    if resume_id:
        r = db.get(Resume, resume_id)
        if r and r.user_id == user_id:
            return r
        return None
    r = db.query(Resume).filter_by(user_id=user_id, is_default=True).first()
    if r:
        return r
    return db.query(Resume).filter_by(user_id=user_id).order_by(Resume.created_at.desc()).first()


def _job_match_target(*, title: str, description: str, city: str | None, country: str, work_mode: str) -> Any:
    """Lightweight stand-in so deterministic match scoring also works for a pasted
    company/job description that is not a published MHAstry job."""
    return SimpleNamespace(
        title=title,
        description=description,
        city=city,
        country=country or "India",
        work_mode=work_mode or "hybrid",
        skills=[],
        graduation_years=[],
        eligibility_rules={},
    )


def build_tailored_resume_version(
    user: Profile,
    job: Job,
    db: Session,
    resume_id: str | None = None,
    template_name: str = "mastry-clean",
) -> ResumeVersion:
    return _build_tailored_resume_version(
        user,
        db,
        job=job,
        title=job.title,
        company_name=job.organization.name if job.organization else "Company",
        description=job.description or "",
        responsibilities=job.responsibilities or "",
        work_mode=job.work_mode or "",
        city=job.city,
        country=job.country or "India",
        resume_id=resume_id,
        template_name=template_name,
    )


def tailor_resume_for_description(
    user: Profile,
    db: Session,
    *,
    job_title: str,
    company_name: str,
    company_description: str,
    resume_id: str | None = None,
    template_name: str = "mastry-clean",
) -> ResumeVersion:
    """Tailor the user's default resume against a free-text company/job description
    (e.g. a JD pasted into the AI assistant). Produces a draft ResumeVersion with no
    job linkage; all facts are still preserved from the default resume."""
    return _build_tailored_resume_version(
        user,
        db,
        job=None,
        title=(job_title or "").strip() or "Target Role",
        company_name=(company_name or "").strip() or "Company",
        description=(company_description or "").strip(),
        responsibilities="",
        work_mode="",
        city=None,
        country="India",
        resume_id=resume_id,
        template_name=template_name,
    )


def _build_tailored_resume_version(
    user: Profile,
    db: Session,
    *,
    job: Job | None,
    title: str,
    company_name: str,
    description: str,
    responsibilities: str = "",
    work_mode: str = "",
    city: str | None = None,
    country: str = "India",
    resume_id: str | None = None,
    template_name: str = "mastry-clean",
) -> ResumeVersion:
    student = db.get(StudentProfile, user.id)
    user_skills = [us.skill.name for us in db.query(UserSkill).filter_by(user_id=user.id).all() if us.skill]
    resume = resolve_default_resume(user.id, db, resume_id=resume_id)

    if not resume:
        raise HTTPException(422, "Please upload a valid resume before tailoring it.")

    base_text = _candidate_evidence_text(resume.raw_text or "")
    source_label = resume.file_name
    quality = assess_resume_document(base_text)
    if not quality["scorable"]:
        raise HTTPException(422, quality["message"])

    match_target = job if job is not None else _job_match_target(
        title=title, description=description, city=city, country=country, work_mode=work_mode
    )
    match = calculate_job_match_score(base_text, match_target, student, user_skills)
    if not match["scorable"]:
        raise HTTPException(422, "The resume or job requirements need review before scoring.")

    matched_str = ", ".join(match["matched_keywords"]) or "No explicit required skills evidenced."
    # Conservative first version: prioritize original evidence rather than
    # asking a model to invent or paraphrase candidate achievements.
    relevant_lines: list[str] = []
    for lines in match["evidence"].values():
        for line in lines:
            if line not in relevant_lines:
                relevant_lines.append(line)
    highlights = "\n".join(f"- {line}" for line in relevant_lines[:8])
    summary = f"Relevant documented skills: {matched_str}"
    highlights_block = (
        f"\n## Role-Aligned Experience & Project Highlights\n{highlights}\n"
        if highlights else ""
    )
    content_md = f"""# {user.full_name}
{user.email}{f' | {user.phone}' if user.phone else ''}

## Relevant Skills
{summary}
{highlights_block}
## Verified Candidate Record (Preserved from Default Resume: {source_label})
{base_text}
"""
    # Score the original evidence only. Reordering or adding a target title,
    # missing skills or formatting must never increase a candidate's score.
    best_ats_score = match["score"]
    diff_notes = [
        {"section": "Relevant Skills", "change": f"Prioritized documented skills: {matched_str}."},
        {"section": "Evidence", "change": "Highlighted matching lines from the original resume without adding qualifications."},
        {"section": "ATS Estimate", "change": f"Original evidence-based match: {best_ats_score}/100. Formatting does not change job relevance."},
        {"section": "Missing Skills", "change": ", ".join(match["missing_keywords"]) or "No explicit skill gaps identified."},
        {"section": "Source Preservation", "change": "Original resume text preserved. Candidate should review before submission."},
    ]

    from app.services.resume_templates import resolve_template_id
    safe_template = resolve_template_id(template_name)

    version = ResumeVersion(
        user_id=user.id,
        resume_id=resume.id,
        job_id=job.id if job is not None else None,
        title=f"{title} @ {company_name} — Tailored Resume",
        template_name=safe_template,
        content_markdown=content_md,
        tailored_summary=summary,
        ats_score=best_ats_score,
        diff_notes=diff_notes,
        status="draft",
        approved_by_student=False,
    )
    db.add(version)
    if job is not None:
        db.add(ResumeAnalysis(
            resume_id=resume.id,
            job_id=job.id,
            ats_score=best_ats_score,
            matched_keywords=match["matched_keywords"],
            missing_keywords=match["missing_keywords"],
            recommendations=[f"Highlight {k} in project bullets if experienced." for k in match["missing_keywords"][:4]],
        ))
    db.commit()
    db.refresh(version)
    return version
