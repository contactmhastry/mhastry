"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Home,
  MessageSquareText,
  MoreHorizontal,
  PlusSquare,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  UserCheck,
} from "lucide-react";
import {
  API_V1,
  ApiError,
  apiFetch,
  type ApplicationRequirements,
  type ApplicationSnapshot,
  type CustomQuestionItem,
  DEFAULT_APPLICATION_REQUIREMENTS,
  getStoredToken,
  isAdminAccount,
  isRecruiterAccount,
} from "@/lib/api";
import { useAuth } from "@/components/AuthContext";
import { useRealtimeTopics } from "@/lib/realtime";
import { ApplicationRequirementsBuilder } from "@/components/ApplicationRequirementsBuilder";
import { CompanyLogo } from "@/components/CompanyLogo";
import { RecruiterOpportunitiesPanel } from "@/components/RecruiterOpportunitiesPanel";

interface RecruiterDashboardData {
  organization: { id: string; name: string; logo_url?: string | null; verification_status: string };
  pending_verification: boolean;
  active_jobs: number;
  total_jobs: number;
  active_opportunities?: number;
  total_opportunities?: number;
  total_applications: number;
  submitted?: number;
  under_review?: number;
  shortlisted: number;
  interviews: number;
  selected: number;
  jobs: Array<{
    id: string;
    slug?: string;
    title: string;
    employment_type?: string;
    status: string;
    verification_status: string;
    city?: string | null;
    work_mode: string;
    applicants_count?: number;
  }>;
}

interface ApplicantRow {
  id: string;
  job_id: string;
  job_title: string;
  candidate_name: string;
  candidate_email: string;
  candidate_phone?: string | null;
  headline?: string | null;
  status: string;
  resume_id?: string | null;
  resume_version_id?: string | null;
  resume_title?: string | null;
  ats_score?: number | null;
  application_snapshot?: ApplicationSnapshot;
  answers?: Array<{ question_id?: string | null; question: string; answer: string }>;
  submitted_at: string;
}

type TriageBucket = "shortlist" | "maybe" | "filtered_out" | "review_required";
type TriageMode = "deterministic" | "hybrid_lexical_semantic" | "full_hybrid";

const RUBRIC_LABELS: Record<string, string> = {
  practical_skill_application: "Practical application of skills",
  role_relevance: "Role relevance",
  project_and_responsibility_relevance: "Projects and responsibilities",
};

const STAGE_STATUS: Record<string, string> = {
  disabled: "AI screening has not been enabled by your administrator.",
  provider_not_configured: "AI screening has not been set up yet.",
  no_scorable_applications: "No resumes are ready to score.",
  batch_limit: "There are too many candidates for this AI screening run.",
  insufficient_excerpts: "Some resumes do not contain enough usable information.",
  provider_unavailable: "The AI service could not complete the experience review.",
  provider_or_validation_failed: "The detailed assessment could not be completed with supporting resume evidence.",
  semantic_unavailable: "The experience review was not completed.",
};

function screeningResultLabel(version: string) {
  if (version === "full-hybrid-v1") return "ATS + AI completed";
  if (version === "lexical-semantic-v1") return "ATS + partial AI review";
  return "ATS completed · AI unavailable";
}

// Explain the documented rubric ratings without inventing a model rationale.
// The quoted lines below each rating are the actual validated resume evidence.
function explainRubricRating(criterion: string, rating: number): string {
  const descriptions: Record<string, string[]> = {
    practical_skill_application: [
      "No relevant practical use of the required skills was identified.",
      "Limited evidence of practical use; skill lists or general claims alone do not demonstrate proficiency.",
      "Some specific relevant tasks are documented, but they cover only part of the required practical skills.",
      "Specific work demonstrates substantial relevant practical skills.",
      "Documented tasks or deliverables demonstrate most of the required practical skills.",
    ],
    role_relevance: [
      "No relevant role responsibilities were identified.",
      "Only limited relevant responsibilities or general role claims are documented.",
      "Some documented responsibilities fit the role, but the excerpt supports only a partial match.",
      "Documented responsibilities provide strong evidence of fit for this role.",
      "Documented responsibilities cover most of the role's important requirements.",
    ],
    project_and_responsibility_relevance: [
      "No relevant project, deliverable or responsibility was identified.",
      "Limited evidence of directly relevant projects or deliverables.",
      "Some relevant projects or responsibilities are documented, but they cover only part of the job.",
      "Documented projects and responsibilities cover substantial job requirements.",
      "Documented projects and responsibilities align with most important job requirements.",
    ],
  };
  return descriptions[criterion]?.[rating] ?? "Review the documented evidence for this rating.";
}

function formatScreeningScore(score: number | null) {
  return score == null ? "Not scored" : `${score}/100`;
}

interface TriageCandidate {
  application_id: string;
  candidate_id: string;
  candidate_name: string;
  application_status: string;
  resume_source: string;
  score: number | null;
  deterministic_score: number | null;
  semantic_score: number | null;
  rubric_score: number | null;
  rubric_criteria: Record<string, { rating: number; evidence: string[]; weighted_score: number }>;
  scoring_mode: TriageMode;
  score_status: string;
  bucket: TriageBucket;
  eligibility_status: "pass" | "fail" | "unknown";
  eligibility_reasons: string[];
  matched_keywords: string[];
  missing_keywords: string[];
  evidence: Record<string, string[]>;
  document_validation: { status: string; message: string; scorable: boolean };
  breakdown: { required_skill_match: number | null; job_keyword_coverage: number | null };
}

interface TriageResponse {
  job_id: string;
  job_title: string;
  scoring_version: string;
  semantic_status: string;
  rubric_status: string;
  shortlist_threshold: number;
  maybe_threshold: number;
  total_applicants: number;
  counts: Record<TriageBucket, number>;
  candidates: TriageCandidate[];
  advisory_only: boolean;
}

const TRIAGE_BUCKETS: { key: TriageBucket; label: string; style: string }[] = [
  { key: "shortlist", label: "Strong Matches", style: "text-emerald-700" },
  { key: "maybe", label: "Potential Matches", style: "text-amber-700" },
  { key: "review_required", label: "Needs Manual Review", style: "text-[#475569]" },
  { key: "filtered_out", label: "Lower Matches", style: "text-[#475569]" },
];

const STAGES = [
  { value: "under_review", label: "Under Review" },
  { value: "shortlisted", label: "Shortlisted (Next Step)" },
  { value: "assessment", label: "Assessment Round" },
  { value: "interview", label: "Interview Stage" },
  { value: "selected", label: "Selected / Offer" },
  { value: "rejected", label: "Not Selected" },
];

export type RecruiterRouteTab = "overview" | "post-job" | "opportunities" | "applicants" | "screening" | "verification";

export default function RecruiterHubPage({ routeTab = "overview" }: { routeTab?: RecruiterRouteTab }) {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const tab = routeTab;
  const [dash, setDash] = useState<RecruiterDashboardData | null>(null);
  const [applicants, setApplicants] = useState<ApplicantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  // Job creation state (full role, eligibility, skills, salary, screening questions)
  const [jobTitle, setJobTitle] = useState("");
  const [jobDesc, setJobDesc] = useState("");
  const [responsibilities, setResponsibilities] = useState("");
  const [employmentType, setEmploymentType] = useState("full_time");
  const [jobCity, setJobCity] = useState("Bengaluru");
  const [jobMode, setJobMode] = useState("hybrid");
  const [educationCriteria, setEducationCriteria] = useState("");
  const [minCgpa, setMinCgpa] = useState("");
  const [gradYearsCsv, setGradYearsCsv] = useState("2025, 2026");
  const [expMonths, setExpMonths] = useState("0");
  const [salaryMin, setSalaryMin] = useState("");
  const [salaryMax, setSalaryMax] = useState("");
  const [skillsCsv, setSkillsCsv] = useState("");
  const [prefSkillsCsv, setPrefSkillsCsv] = useState("");
  const [appRequirements, setAppRequirements] = useState<ApplicationRequirements>(
    DEFAULT_APPLICATION_REQUIREMENTS
  );
  const [customQuestions, setCustomQuestions] = useState<CustomQuestionItem[]>([
    {
      question_text: "Why are you interested in this role?",
      question_type: "long_answer",
      options: [],
      is_required: true,
      display_order: 0,
    },
  ]);

  // Applicant review & reply state
  const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
  const [replyStage, setReplyStage] = useState("shortlisted");
  const [replyMessage, setReplyMessage] = useState("");
  const [openActionId, setOpenActionId] = useState<string | null>(null);
  const [expandedApplicantId, setExpandedApplicantId] = useState<string | null>(null);

  // Interview scheduling state
  const [schedulingId, setSchedulingId] = useState<string | null>(null);
  const [interviewTitle, setInterviewTitle] = useState("Technical Interview");
  const [interviewAt, setInterviewAt] = useState("");
  const [interviewLink, setInterviewLink] = useState("");

  // Company setup & verification state
  const [needsOrgSetup, setNeedsOrgSetup] = useState(false);

  // Recruiter resume triage state
  const [triageJobId, setTriageJobId] = useState("");
  const [triageShortlistThreshold, setTriageShortlistThreshold] = useState(80);
  const [triageMaybeThreshold, setTriageMaybeThreshold] = useState(55);
  const [triageExternalConfirmed, setTriageExternalConfirmed] = useState(false);
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageResult, setTriageResult] = useState<TriageResponse | null>(null);
  const [triageBucket, setTriageBucket] = useState<TriageBucket>("shortlist");
  const [triageSearch, setTriageSearch] = useState("");
  const visibleTriageCandidates = (triageResult?.candidates ?? []).filter(
    (candidate) =>
      candidate.bucket === triageBucket &&
      candidate.candidate_name.toLowerCase().includes(triageSearch.trim().toLowerCase())
  );
  const [orgName, setOrgName] = useState("");
  const [orgWebsite, setOrgWebsite] = useState("");
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoUploading, setLogoUploading] = useState(false);
  const [regRef, setRegRef] = useState("");
  const [docNotes, setDocNotes] = useState("");

  useEffect(() => {
    return () => {
      if (logoPreview) URL.revokeObjectURL(logoPreview);
    };
  }, [logoPreview]);

  function validateLogoSelection(file: File): string | null {
    const allowedTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
    if (!allowedTypes.has(file.type)) {
      return "Please upload a PNG, JPG, or WebP image for your company logo.";
    }
    if (file.size > 2 * 1024 * 1024) {
      return "Company logo must be 2 MB or smaller.";
    }
    return null;
  }

  function handleSetupLogoPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const validationErr = validateLogoSelection(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setError("");
    if (logoPreview) URL.revokeObjectURL(logoPreview);
    setLogoFile(file);
    setLogoPreview(URL.createObjectURL(file));
  }

  async function uploadLogoToServer(file: File): Promise<string | null> {
    const token = getStoredToken();
    const formData = new FormData();
    formData.append("logo", file);
    const res = await fetch(`${API_V1}/recruiter/company/logo`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: formData,
    });
    const data = (await res.json().catch(() => null)) as { logo_url?: string; detail?: string } | null;
    if (!res.ok) {
      throw new Error(data?.detail || "Could not upload company logo.");
    }
    return data?.logo_url ?? null;
  }

  async function handleCompanyLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const validationErr = validateLogoSelection(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setError("");
    setNotice("");
    setLogoUploading(true);
    try {
      const nextUrl = await uploadLogoToServer(file);
      setDash((prev) =>
        prev ? { ...prev, organization: { ...prev.organization, logo_url: nextUrl } } : prev
      );
      setNotice("Company logo updated. It will now appear on all your job posts.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload company logo.");
    } finally {
      setLogoUploading(false);
    }
  }

  async function handleCompanyLogoRemove() {
    setError("");
    setNotice("");
    setLogoUploading(true);
    try {
      await apiFetch("/recruiter/company/logo", { method: "DELETE" });
      setDash((prev) =>
        prev ? { ...prev, organization: { ...prev.organization, logo_url: null } } : prev
      );
      setNotice("Company logo removed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove company logo.");
    } finally {
      setLogoUploading(false);
    }
  }

  const handlePanelNotice = useCallback((m: string) => {
    setError("");
    setNotice(m);
  }, []);

  const handlePanelError = useCallback((m: string) => {
    setNotice("");
    setError(m);
  }, []);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError("");
    try {
      const [d, apps] = await Promise.all([
        apiFetch<RecruiterDashboardData>("/recruiter/dashboard"),
        apiFetch<ApplicantRow[]>("/recruiter/applicants").catch(() => []),
      ]);
      setDash(d);
      setNeedsOrgSetup(false);
      setApplicants(apps);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setNeedsOrgSetup(true);
      } else {
        setError(err instanceof Error ? err.message : "Could not load Recruiter Hub.");
      }
    } finally {
      setLoading(false);
    }
  }, [user]);

  useRealtimeTopics(dash?.organization?.id ? [`org:${dash.organization.id}`] : [], (msg) => {
    if (msg.event === "applicant.received") {
      setNotice(`New application received from ${String(msg.payload?.candidate_name || "a candidate")} for ${String(msg.payload?.job_title || "your job")}!`);
      void loadAll();
    } else if (["application.updated", "job.updated", "interview.scheduled"].includes(msg.event)) {
      void loadAll();
    }
  });

  useEffect(() => {
    if (!user) return;
    let active = true;
    async function init() {
      try {
        const [d, apps] = await Promise.all([
          apiFetch<RecruiterDashboardData>("/recruiter/dashboard"),
          apiFetch<ApplicantRow[]>("/recruiter/applicants").catch(() => []),
        ]);
        if (!active) return;
        setDash(d);
        setNeedsOrgSetup(false);
        setApplicants(apps);
      } catch (err) {
        if (active) {
          if (err instanceof ApiError && err.status === 404) {
            setNeedsOrgSetup(true);
          } else {
            setError(err instanceof Error ? err.message : "Could not load Recruiter Hub.");
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [user]);

  async function createJob(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      const gradYears = gradYearsCsv
        .split(",")
        .map((y) => Number(y.trim()))
        .filter((y) => Number.isFinite(y) && y >= 2000);
      const eligibilityRules: Record<string, unknown> = {};
      if (minCgpa.trim()) eligibilityRules.min_cgpa = Number(minCgpa);

      const parsedMinSal = salaryMin.trim() ? Number(salaryMin) : null;
      const parsedMaxSal = salaryMax.trim() ? Number(salaryMax) : null;
      if (parsedMinSal !== null && (Number.isNaN(parsedMinSal) || parsedMinSal < 0 || parsedMinSal > 1_000_000_000)) {
        setError("Minimum salary must be between 0 and 1,000,000,000.");
        return;
      }
      if (parsedMaxSal !== null && (Number.isNaN(parsedMaxSal) || parsedMaxSal < 0 || parsedMaxSal > 1_000_000_000)) {
        setError("Maximum salary must be between 0 and 1,000,000,000.");
        return;
      }
      if (parsedMinSal !== null && parsedMaxSal !== null && parsedMaxSal < parsedMinSal) {
        setError("Maximum salary must be greater than or equal to minimum salary.");
        return;
      }

      await apiFetch("/recruiter/jobs", {
        method: "POST",
        body: JSON.stringify({
          title: jobTitle.trim(),
          description: jobDesc.trim(),
          responsibilities: responsibilities.trim() || null,
          education_criteria: educationCriteria.trim() || null,
          employment_type: employmentType,
          work_mode: jobMode,
          city: jobCity.trim() || null,
          experience_min_months: Number(expMonths) || 0,
          salary_min: parsedMinSal,
          salary_max: parsedMaxSal,
          graduation_years: gradYears,
          eligibility_rules: eligibilityRules,
          required_skills: skillsCsv.split(",").map((s) => s.trim()).filter(Boolean),
          preferred_skills: prefSkillsCsv.split(",").map((s) => s.trim()).filter(Boolean),
          application_requirements: appRequirements,
          custom_questions: customQuestions.map((q, idx) => ({
            ...q,
            display_order: idx,
          })),
          screening_questions: customQuestions.map((q) => q.question_text).filter(Boolean),
          publish_immediately: true,
        }),
      });
      setJobTitle("");
      setJobDesc("");
      setResponsibilities("");
      setSkillsCsv("");
      setPrefSkillsCsv("");
      setNotice("Requisition published and is now visible on the Candidate Portal.");
      await loadAll();
      router.push("/recruiter");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create job.");
    }
  }

  async function deleteJob(jobId: string, title: string) {
    if (!window.confirm(`Delete requisition "${title}" and its associated applicants?`)) return;
    setError("");
    setNotice("");
    try {
      await apiFetch(`/recruiter/jobs/${jobId}`, { method: "DELETE" });
      setNotice(`Requisition "${title}" deleted.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete job requisition.");
    }
  }

  async function quickUpdateStage(applicationId: string, status: "shortlisted" | "rejected") {
    setOpenActionId(null);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/recruiter/applications/${applicationId}/stage`, {
        method: "PATCH",
        body: JSON.stringify({ status, note: null }),
      });
      setNotice(
        status === "shortlisted"
          ? "Candidate accepted/shortlisted and notified by email."
          : "Candidate status updated to Not Selected."
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update application stage.");
    }
  }

  async function sendApplicantReply(applicationId: string) {
    setError("");
    setNotice("");
    try {
      await apiFetch(`/recruiter/applications/${applicationId}/stage`, {
        method: "PATCH",
        body: JSON.stringify({
          status: replyStage,
          note: replyMessage.trim() || null,
        }),
      });
      setReplyTargetId(null);
      setReplyMessage("");
      setNotice("Candidate stage updated and notification email dispatched.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send reply.");
    }
  }

  async function runResumeTriage() {
    const jobId = triageJobId || dash?.jobs?.[0]?.id || "";
    if (!jobId) {
      setError("Select a job before evaluating applicants.");
      return;
    }
    if (
      !Number.isInteger(triageMaybeThreshold) ||
      !Number.isInteger(triageShortlistThreshold) ||
      triageMaybeThreshold < 0 ||
      triageShortlistThreshold > 100 ||
      triageMaybeThreshold >= triageShortlistThreshold
    ) {
      setError("Enter whole-number match scores from 0 to 100, with the potential match score below the strong match score.");
      return;
    }

    if (!triageExternalConfirmed) {
      setError("Please confirm permission to share limited resume excerpts with the AI service.");
      return;
    }

    setTriageLoading(true);
    setTriageExternalConfirmed(false);
    setError("");
    setNotice("");
    setTriageResult(null);
    setTriageSearch("");
    try {
      const response = await apiFetch<TriageResponse>(
        `/recruiter/jobs/${jobId}/resume-triage`,
        {
          method: "POST",
          body: JSON.stringify({
            shortlist_threshold: triageShortlistThreshold,
            maybe_threshold: triageMaybeThreshold,
            use_semantic: true,
            use_llm_rubric: true,
          }),
        }
      );
      setTriageResult(response);
      setTriageBucket(
        response.counts.shortlist > 0 ? "shortlist" :
        response.counts.maybe > 0 ? "maybe" :
        response.counts.review_required > 0 ? "review_required" : "shortlist"
      );
      setNotice(`Evaluated ${response.total_applicants} applications for ${response.job_title}. Application stages remain unchanged.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to evaluate applications.");
    } finally {
      setTriageLoading(false);
    }
  }

  async function downloadCandidateResume(applicationId: string, candidateName: string) {
    try {
      const token = getStoredToken();
      const res = await fetch(`${API_V1}/recruiter/applicants/${applicationId}/resume/download`, {
        credentials: "include",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`Could not fetch resume (${res.status})`);
      const cd = res.headers.get("Content-Disposition") || "";
      const match = cd.match(/filename="?([^"]+)"?/i);
      const fallbackName = `${candidateName.replace(/[^a-zA-Z0-9_-]+/g, "-")}-resume.md`;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = match?.[1] || fallbackName;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not download candidate resume.");
    }
  }

  async function scheduleInterview(applicationId: string) {
    if (!interviewAt) {
      setError("Pick a date and time for the interview.");
      return;
    }
    const parsedDt = new Date(interviewAt);
    if (Number.isNaN(parsedDt.getTime())) {
      setError("Enter a valid interview date and time.");
      return;
    }
    if (interviewLink.trim() && !/^https?:\/\//i.test(interviewLink.trim())) {
      setError("Meeting link must start with http:// or https://.");
      return;
    }
    setError("");
    setNotice("");
    try {
      const qs = new URLSearchParams({
        title: interviewTitle.trim() || "Interview",
        scheduled_at: parsedDt.toISOString(),
        meeting_link: interviewLink.trim(),
      });
      await apiFetch(`/recruiter/applications/${applicationId}/interviews?${qs.toString()}`, {
        method: "POST",
      });
      setSchedulingId(null);
      setInterviewLink("");
      setNotice("Interview scheduled and emailed to candidate.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not schedule interview.");
    }
  }

  async function submitVerification(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await apiFetch("/recruiter/company/verification", {
        method: "POST",
        body: JSON.stringify({
          registration_ref: regRef.trim(),
          document_notes: docNotes.trim(),
        }),
      });
      setNotice("Company verification submitted.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit verification.");
    }
  }

  async function registerOrganization(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await apiFetch("/organizations", {
        method: "POST",
        body: JSON.stringify({
          kind: "employer",
          name: orgName.trim(),
          website: orgWebsite.trim() || null,
          official_email: user?.email,
        }),
      });
      if (logoFile) {
        try {
          await uploadLogoToServer(logoFile);
          if (logoPreview) URL.revokeObjectURL(logoPreview);
          setLogoFile(null);
          setLogoPreview(null);
          setNotice("Company registered and logo uploaded.");
        } catch (logoErr) {
          setNotice("Company registered.");
          setError(logoErr instanceof Error ? logoErr.message : "Logo upload failed; you can retry in Company Verification.");
        }
      } else {
        setNotice("Company registered.");
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not register company.");
    }
  }

  if (authLoading) {
    return <div className="mx-auto max-w-6xl px-4 py-10"><div className="h-72 animate-pulse rounded-3xl bg-white" /></div>;
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-14 text-center">
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-8">
          <UserCheck className="mx-auto h-10 w-10 text-[#0A65CC]" />
          <h1 className="mt-3 text-2xl font-bold text-[#18191C]">Recruiter Hub</h1>
          <p className="mt-1 text-sm text-[#5E6670]">
            Sign in with your professional company email to post jobs, review applicants, and reply.
          </p>
          <Link
            href="/recruiter/login?next=/recruiter"
            className="mt-5 inline-block rounded-[4px] bg-[#0A65CC] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#0852A6]"
          >
            Sign in as Recruiter
          </Link>
        </div>
      </div>
    );
  }

  if (!isRecruiterAccount(user) && !isAdminAccount(user)) {
    return (
      <div className="mx-auto max-w-xl px-4 py-14 text-center">
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-8 space-y-3">
          <ShieldAlert className="mx-auto h-10 w-10 text-amber-600" />
          <h1 className="text-xl font-bold text-[#18191C]">Recruiter Access Required</h1>
          <p className="text-sm text-[#5E6670]">
            You are signed in with a candidate account ({user.email}). Open your Candidate Hub to browse opportunities and track applications.
          </p>
          <Link href="/dashboard" className="inline-block rounded-[4px] bg-[#0A65CC] px-6 py-2.5 text-sm font-semibold text-white">
            Go to Candidate Hub
          </Link>
        </div>
      </div>
    );
  }

  const sidebarItems = [
    { k: "overview", label: "Manage Jobs", href: "/recruiter", icon: Home },
    { k: "post-job", label: "Add Job", href: "/recruiter/post-job", icon: PlusSquare },
    { k: "applicants", label: "View Applications", href: "/recruiter/applicants", icon: UserCheck },
    { k: "opportunities", label: "Programs & Events", href: "/recruiter/opportunities", icon: Trophy },
    { k: "screening", label: "Smart Screening", href: "/recruiter/screening", icon: Sparkles },
    { k: "verification", label: "Company Verification", href: "/recruiter/verification", icon: ShieldCheck },
  ] as const;

  return (
    <div className="min-h-[calc(100vh-72px)] bg-white">
      <div className="flex flex-col lg:flex-row">
        {/* Clean Full-Height White Sidebar (matches InsiderJobs reference exactly) */}
        <aside className="w-full shrink-0 border-b border-[#E5E7EB] bg-white lg:w-60 lg:border-b-0 lg:border-r lg:min-h-[calc(100vh-72px)]">
          <nav className="flex flex-row overflow-x-auto py-2 lg:flex-col lg:overflow-visible lg:py-5" aria-label="Recruiter navigation">
            {sidebarItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.k;
              return (
                <Link
                  key={item.k}
                  href={item.href}
                  className={`flex shrink-0 items-center gap-3 px-6 py-3 text-[13.5px] transition whitespace-nowrap ${
                    active
                      ? "border-b-4 border-[#0A65CC] bg-[#E7F0FA] font-semibold text-[#18191C] lg:border-b-0 lg:border-r-4"
                      : "border-b-4 border-transparent font-medium text-[#474D6A] hover:bg-[#F5F7FA] hover:text-[#18191C] lg:border-b-0 lg:border-r-4"
                  }`}
                >
                  <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? "text-[#0A65CC]" : "text-[#474D6A]"}`} strokeWidth={1.8} />
                  <span>{item.label}</span>
                </Link>
              );
            })}

            <div className="hidden lg:block my-4 mx-6 border-t border-[#E5E7EB]" />

            <Link
              href="/community"
              className="hidden lg:flex items-center gap-3 px-6 py-2.5 text-[13px] font-medium text-[#474D6A] hover:bg-[#F5F7FA] hover:text-[#18191C]"
            >
              <MessageSquareText className="h-[17px] w-[17px] text-[#474D6A]" strokeWidth={1.8} />
              <span>Community</span>
            </Link>
          </nav>
        </aside>

        {/* Main Clean White Workspace Canvas */}
        <div className="min-w-0 flex-1 bg-white px-5 py-7 sm:px-8 lg:px-10 lg:py-8 space-y-5">
          {dash?.pending_verification && (
            <div className="flex items-start gap-3 rounded-[6px] border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
              <div>
                <p className="font-bold">Email verification required</p>
                <p className="mt-0.5">
                  Complete verification at{" "}
                  <Link href={`/verify-email?email=${encodeURIComponent(user.email)}`} className="font-bold underline">
                    Verify Email
                  </Link>{" "}
                  to activate job publishing across the candidate portal.
                </p>
              </div>
            </div>
          )}

          {notice && (
            <div className="flex items-center gap-2 rounded-[6px] border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" /> {notice}
            </div>
          )}
          {error && (
            <div className="rounded-[6px] border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}

          {loading ? (
            <div className="h-64 animate-pulse rounded-[6px] border border-[#E5E7EB] bg-[#F8FAFC]" />
          ) : needsOrgSetup ? (
            <form onSubmit={registerOrganization} className="max-w-xl space-y-4">
              <h1 className="text-lg font-bold text-[#18191C]">Register Your Organization</h1>
              <p className="text-xs text-[#5E6670]">
                Complete your company profile to begin publishing verified requisitions.
              </p>
              <div className="space-y-3">
                <input
                  required
                  minLength={2}
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="Registered company name"
                  className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#0A65CC]"
                />
                <input
                  type="url"
                  value={orgWebsite}
                  onChange={(e) => setOrgWebsite(e.target.value)}
                  placeholder="https://yourcompany.com"
                  className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#0A65CC]"
                />
                <div className="flex flex-wrap items-center gap-4 rounded-[6px] border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-4">
                  <CompanyLogo
                    name={orgName || "M"}
                    logoUrl={logoPreview}
                    size="lg"
                    bordered
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-sm font-semibold text-[#18191C]">Company Logo (optional)</p>
                    <p className="text-xs text-[#5E6670]">
                      Shown on all job posts from your company. PNG, JPG, or WebP · Max 2 MB.
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-semibold text-[#18191C] transition hover:border-[#0A65CC] hover:text-[#0A65CC]">
                        <Upload className="h-3.5 w-3.5" />
                        {logoFile ? "Change Logo" : "Upload Logo"}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleSetupLogoPick}
                          className="sr-only"
                        />
                      </label>
                      {logoFile && (
                        <button
                          type="button"
                          onClick={() => {
                            if (logoPreview) URL.revokeObjectURL(logoPreview);
                            setLogoFile(null);
                            setLogoPreview(null);
                          }}
                          className="rounded-[4px] px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
              <button type="submit" className="rounded-[4px] bg-[#18191C] px-7 py-2.5 text-xs font-semibold text-white hover:bg-[#0A65CC]">
                Create Organization
              </button>
            </form>
          ) : tab === "overview" ? (
            <div className="max-w-5xl space-y-5">
              {/* Compact Minimal KPI Row */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {[
                  { label: "Active Jobs", val: dash?.active_jobs ?? 0, href: "/recruiter" },
                  { label: "Live Hackathons", val: dash?.active_opportunities ?? 0, href: "/recruiter/opportunities" },
                  { label: "Applications", val: dash?.total_applications ?? 0, href: "/recruiter/applicants" },
                  { label: "Shortlisted", val: dash?.shortlisted ?? 0, href: "/recruiter/applicants" },
                  { label: "Interviews", val: dash?.interviews ?? 0, href: "/recruiter/applicants" },
                ].map((kpi) => (
                  <Link
                    key={kpi.label}
                    href={kpi.href}
                    className="rounded-[6px] border border-[#E5E7EB] bg-white px-4 py-3 transition hover:border-[#0A65CC]"
                  >
                    <p className="text-[11px] font-medium text-[#767F8C]">{kpi.label}</p>
                    <p className="mt-0.5 font-mono text-xl font-bold text-[#18191C]">{kpi.val}</p>
                  </Link>
                ))}
              </div>

              {/* Manage Jobs Table — Exact Reference Layout */}
              <div className="overflow-x-auto rounded-[6px] border border-[#E5E7EB] bg-white">
                <table className="w-full min-w-[660px] text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] text-xs font-semibold text-[#18191C]">
                      <th className="w-12 px-5 py-3.5">#</th>
                      <th className="px-4 py-3.5">Job Title</th>
                      <th className="px-4 py-3.5">Status</th>
                      <th className="px-4 py-3.5">Location</th>
                      <th className="px-4 py-3.5 text-center">Applicants</th>
                      <th className="px-4 py-3.5 text-center">Visible</th>
                      <th className="px-5 py-3.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {(dash?.jobs || []).length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-5 py-12 text-center text-xs text-[#767F8C]">
                          No jobs posted yet. Click &ldquo;Add new job&rdquo; below to publish your first opening.
                        </td>
                      </tr>
                    ) : (
                      dash?.jobs.map((j, idx) => (
                        <tr key={j.id} className="text-[#474D6A] transition hover:bg-[#F8FAFC]">
                          <td className="px-5 py-4 text-[#767F8C]">{idx + 1}</td>
                          <td className="px-4 py-4 font-medium text-[#18191C]">
                            <Link href={`/jobs/${j.slug || j.id}`} className="hover:text-[#0A65CC]">
                              {j.title}
                            </Link>
                          </td>
                          <td className="px-4 py-4">
                            <span className="inline-flex rounded-[4px] bg-[#E7F0FA] px-2.5 py-0.5 text-[11px] font-semibold capitalize text-[#0A65CC]">
                              {j.status.replace("_", " ")}
                            </span>
                          </td>
                          <td className="px-4 py-4">{j.city || j.work_mode}</td>
                          <td className="px-4 py-4 text-center">
                            <Link
                              href="/recruiter/applicants"
                              className="font-semibold text-[#18191C] hover:text-[#0A65CC] hover:underline"
                            >
                              {String(j.applicants_count ?? 0).padStart(2, "0")}
                            </Link>
                          </td>
                          <td className="px-4 py-4 text-center">
                            <input
                              type="checkbox"
                              checked={j.status === "published"}
                              readOnly
                              aria-label={`${j.title} visible`}
                              className="h-4 w-4 accent-[#0A65CC] pointer-events-none"
                            />
                          </td>
                          <td className="px-5 py-4 text-right">
                            <div className="inline-flex items-center gap-2">
                              {j.status === "published" && (
                                <Link
                                  href={`/jobs/${j.slug || j.id}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 rounded-[4px] bg-[#E7F0FA] px-2.5 py-1 text-[11px] font-semibold text-[#0A65CC] hover:bg-[#D5E6FA]"
                                >
                                  View <ExternalLink className="h-3 w-3" />
                                </Link>
                              )}
                              <button
                                type="button"
                                aria-label={`Delete ${j.title}`}
                                onClick={() => void deleteJob(j.id, j.title)}
                                className="rounded-[4px] p-1.5 text-[#767F8C] hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end">
                <Link
                  href="/recruiter/post-job"
                  className="rounded-[4px] bg-[#18191C] px-7 py-2.5 text-xs font-semibold text-white transition hover:bg-[#0A65CC]"
                >
                  Add new job
                </Link>
              </div>
            </div>
      ) : tab === "post-job" ? (
        <form onSubmit={createJob} className="max-w-2xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-sm font-medium text-[#18191C]">Job Title</label>
          </div>
          <input
            required
            minLength={3}
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
            placeholder="Type here"
            className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-sm text-[#18191C] placeholder:text-[#9CA3AF] outline-none focus:border-[#0A65CC]"
          />

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-[#18191C]">Job Description</label>
            <textarea
              required
              minLength={20}
              rows={4}
              value={jobDesc}
              onChange={(e) => setJobDesc(e.target.value)}
              placeholder="Type here (minimum 20 characters)"
              className="w-full rounded-[4px] border border-[#D1D5DB] bg-white p-3.5 text-sm text-[#18191C] placeholder:text-[#9CA3AF] outline-none focus:border-[#0A65CC]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-[#18191C]">Responsibilities (Optional)</label>
            <textarea
              rows={3}
              value={responsibilities}
              onChange={(e) => setResponsibilities(e.target.value)}
              placeholder="One bullet per line"
              className="w-full rounded-[4px] border border-[#D1D5DB] bg-white p-3.5 text-sm text-[#18191C] placeholder:text-[#9CA3AF] outline-none focus:border-[#0A65CC]"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#18191C]">Job Type</label>
              <select
                value={employmentType}
                onChange={(e) => setEmploymentType(e.target.value)}
                className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-2.5 text-sm text-[#474D6A] outline-none focus:border-[#0A65CC]"
              >
                <option value="full_time">Full Time</option>
                <option value="internship">Internship</option>
                <option value="contract">Contract</option>
                <option value="part_time">Part Time</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#18191C]">Job Location</label>
              <input
                value={jobCity}
                onChange={(e) => setJobCity(e.target.value)}
                placeholder="City"
                className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-2.5 text-sm text-[#18191C] outline-none focus:border-[#0A65CC]"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#18191C]">Work Mode</label>
              <select
                value={jobMode}
                onChange={(e) => setJobMode(e.target.value)}
                className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-2.5 text-sm text-[#474D6A] outline-none focus:border-[#0A65CC]"
              >
                <option value="hybrid">Hybrid</option>
                <option value="onsite">Onsite</option>
                <option value="remote">Remote</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#18191C]">Salary Min (INR)</label>
              <input
                type="number"
                min={0}
                max={1000000000}
                value={salaryMin}
                onChange={(e) => setSalaryMin(e.target.value)}
                placeholder="0"
                className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#0A65CC]"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#18191C]">Salary Max (INR)</label>
              <input
                type="number"
                min={0}
                max={1000000000}
                value={salaryMax}
                onChange={(e) => setSalaryMax(e.target.value)}
                placeholder="0"
                className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#0A65CC]"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#18191C]">Required Skills</label>
              <input
                value={skillsCsv}
                onChange={(e) => setSkillsCsv(e.target.value)}
                placeholder="Comma-separated skills"
                className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#0A65CC]"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#18191C]">Preferred Skills</label>
              <input
                value={prefSkillsCsv}
                onChange={(e) => setPrefSkillsCsv(e.target.value)}
                placeholder="Optional preferred skills"
                className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#0A65CC]"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <input
              value={educationCriteria}
              onChange={(e) => setEducationCriteria(e.target.value)}
              placeholder="Eligibility (e.g. Graduate)"
              className="rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-2 text-xs outline-none focus:border-[#0A65CC]"
            />
            <input
              type="number"
              min={0}
              max={10}
              step="0.1"
              value={minCgpa}
              onChange={(e) => setMinCgpa(e.target.value)}
              placeholder="Min CGPA"
              className="rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-2 text-xs outline-none focus:border-[#0A65CC]"
            />
            <input
              value={gradYearsCsv}
              onChange={(e) => setGradYearsCsv(e.target.value)}
              placeholder="Batches (2025, 2026)"
              className="rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-2 text-xs outline-none focus:border-[#0A65CC]"
            />
            <input
              type="number"
              min={0}
              max={600}
              value={expMonths}
              onChange={(e) => setExpMonths(e.target.value)}
              placeholder="Min Exp (mos)"
              className="rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-2 text-xs outline-none focus:border-[#0A65CC]"
            />
          </div>

          <ApplicationRequirementsBuilder
            requirements={appRequirements}
            onChangeRequirements={setAppRequirements}
            questions={customQuestions}
            onChangeQuestions={setCustomQuestions}
          />

          <button
            type="submit"
            className="rounded-[4px] bg-[#18191C] px-10 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-[#0A65CC]"
          >
            ADD
          </button>
        </form>
      ) : tab === "opportunities" ? (
        <RecruiterOpportunitiesPanel
          organizationId={dash?.organization.id}
          organizationName={dash?.organization.name}
          onNotice={handlePanelNotice}
          onError={handlePanelError}
        />
      ) : tab === "screening" ? (
        <div className="space-y-5">
          {!dash || dash.jobs.length === 0 ? (
            <div className="rounded-[6px] border border-dashed border-[#D1D5DB] bg-white p-10 text-center text-sm text-[#5E6670]">
              <Sparkles className="mx-auto h-8 w-8 text-[#0A65CC]" />
              <p className="mt-2 font-bold text-[#18191C]">Add a job before screening applicants.</p>
              <Link href="/recruiter/post-job" className="mt-4 inline-flex rounded-[4px] bg-[#18191C] px-6 py-2 text-xs font-semibold text-white">
                Add Job
              </Link>
            </div>
          ) : (
            <section className="space-y-5 rounded-[6px] border border-[#E5E7EB] bg-white p-4 sm:p-6">
              <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E7EB] pb-4">
                <div>
                  <h2 className="text-xl font-bold text-[#18191C]">Smart Screening</h2>
                  <p className="mt-1 max-w-xl text-xs leading-relaxed text-[#5E6670]">
                    Compare ATS and AI job match scores in a single review. See the qualifications documented in each resume and what needs verification.
                  </p>
                </div>
                <Link href="/recruiter/applicants" className="rounded-[4px] border border-[#D1D5DB] px-3 py-2 text-xs font-semibold text-[#0A65CC] hover:bg-[#E7F0FA]">
                  Manage applications
                </Link>
              </header>

              <label className="block space-y-1.5">
                <span className="text-sm font-semibold text-[#18191C]">Which job are you hiring for?</span>
                <select
                  value={triageJobId || dash.jobs[0]?.id || ""}
                  disabled={triageLoading}
                  onChange={(e) => { setTriageJobId(e.target.value); setTriageExternalConfirmed(false); setTriageResult(null); }}
                  className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#0A65CC]"
                >
                  {dash.jobs.map((job) => (
                    <option key={job.id} value={job.id}>{job.title}</option>
                  ))}
                </select>
              </label>

              <fieldset className="space-y-3" disabled={triageLoading}>
                <label className="flex items-start gap-2 rounded-lg border border-[#D1D5DB] bg-white p-3 text-xs leading-relaxed text-[#475569]">
                  <input type="checkbox" checked={triageExternalConfirmed}
                    onChange={(e) => setTriageExternalConfirmed(e.target.checked)}
                    className="mt-0.5 accent-[#0A65CC]" />
                  <span>I confirm my organization is authorized to share limited resume excerpts with Google Gemini for this screening. Personal information may still be present.</span>
                </label>
                <p className="text-xs text-[#5E6670]">Detailed AI review currently supports up to 5 scorable resumes per job. If AI cannot complete, available scores remain visible and incomplete assessments are clearly marked.</p>
              </fieldset>

              <details className="rounded-lg border border-[#E5E7EB] p-3">
                <summary className="cursor-pointer text-sm font-semibold text-[#474D6A]">Advanced settings</summary>
                <fieldset disabled={triageLoading} className="mt-4 space-y-3">
                  <p className="text-xs text-[#5E6670]">Adjust these scores to organize candidates into review groups. Candidates with missing or failed eligibility checks may be placed in other groups regardless of score.</p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="space-y-1.5">
                      <span className="text-xs font-semibold text-[#18191C]">Minimum score for Strong Matches</span>
                      <input type="number" min={1} max={100} step={1} value={triageShortlistThreshold}
                        onChange={(e) => { setTriageShortlistThreshold(Number(e.target.value)); setTriageExternalConfirmed(false); setTriageResult(null); }}
                        className="w-full rounded-md border border-[#D1D5DB] px-3 py-2.5 text-sm outline-none focus:border-[#0A65CC]" />
                    </label>
                    <label className="space-y-1.5">
                      <span className="text-xs font-semibold text-[#18191C]">Minimum score for Potential Matches</span>
                      <input type="number" min={0} max={99} step={1} value={triageMaybeThreshold}
                        onChange={(e) => { setTriageMaybeThreshold(Number(e.target.value)); setTriageExternalConfirmed(false); setTriageResult(null); }}
                        className="w-full rounded-md border border-[#D1D5DB] px-3 py-2.5 text-sm outline-none focus:border-[#0A65CC]" />
                    </label>
                  </div>
                </fieldset>
              </details>

              <div className="flex flex-wrap items-center gap-3">
                <button type="button" disabled={triageLoading || !triageExternalConfirmed} onClick={() => void runResumeTriage()}
                  className="inline-flex items-center gap-2 rounded-md bg-[#0A65CC] px-5 py-3 text-sm font-semibold text-white hover:bg-[#0852A6] disabled:opacity-60">
                  <Sparkles className="h-4 w-4" />
                  {triageLoading ? "Reviewing applications…" : "Screen Applicants"}
                </button>
                <span className="text-xs text-[#5E6670]">No applications are automatically shortlisted or rejected.</span>
              </div>

              {triageResult && (
                <div className="space-y-4" aria-label="Screening results">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-[#E5E7EB] pt-5">
                    <div>
                      <h3 className="text-lg font-bold text-[#18191C]">Screening Results</h3>
                      <p className="mt-1 text-sm text-[#474D6A]">{triageResult.job_title}</p>
                      <p className="text-xs text-[#5E6670]">{triageResult.total_applicants} applications reviewed</p>
                    </div>
                    <p className="rounded bg-[#E7F0FA] px-2.5 py-1 text-xs font-semibold text-[#0A65CC]">{screeningResultLabel(triageResult.scoring_version)}</p>
                  </div>
                  {[
                    { label: "Experience review", status: triageResult.semantic_status },
                    { label: "Detailed assessment", status: triageResult.rubric_status },
                  ].filter((stage) => stage.status && stage.status !== "not_requested" && stage.status !== "completed").map((stage) => (
                    <p key={stage.label} role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      <strong>{stage.label} not completed:</strong> {STAGE_STATUS[stage.status] || "Evaluation unavailable."} Only completed assessments contribute to the results.
                    </p>
                  ))}
                  <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                    {TRIAGE_BUCKETS.map((bucket) => (
                      <button key={bucket.key} type="button" aria-pressed={triageBucket === bucket.key}
                        onClick={() => { setTriageBucket(bucket.key); setTriageSearch(""); }}
                        className={`rounded-lg border p-3 text-left transition ${triageBucket === bucket.key ? "border-[#0A65CC] bg-[#F0F6FF] ring-1 ring-[#0A65CC]" : "border-[#E5E7EB] hover:bg-[#F8FAFC]"}`}>
                        <span className={`block text-xs font-semibold ${bucket.style}`}>{bucket.label}</span>
                        <span className="mt-1 block text-2xl font-bold tabular-nums text-[#18191C]">{triageResult.counts[bucket.key]}</span>
                      </button>
                    ))}
                  </div>
                  <p className="text-xs leading-relaxed text-[#5E6670]">
                    Candidates are grouped by the completed overall match score and eligibility checks. Both scores describe documented job relevance, not hiring probability. All groups remain accessible.
                  </p>
                  <label className="block max-w-sm space-y-1">
                    <span className="text-xs font-semibold text-[#18191C]">Search this category</span>
                    <input type="search" value={triageSearch} onChange={(e) => setTriageSearch(e.target.value)}
                      placeholder="Candidate name"
                      className="w-full rounded-[4px] border border-[#D1D5DB] px-3 py-2 text-sm outline-none focus:border-[#0A65CC]" />
                  </label>
                  {visibleTriageCandidates.length === 0 ? (
                    <div className="rounded-lg border border-[#E5E7EB] p-8 text-center text-sm text-[#5E6670]">
                      {triageSearch.trim() ? "No candidates match your search." : "No applicants in this category."}
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E5E7EB] rounded-lg border border-[#E5E7EB]">
                      {visibleTriageCandidates.map((candidate) => (
                        <article key={candidate.application_id} className="space-y-3 p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <h4 className="text-sm font-bold text-[#18191C]">{candidate.candidate_name}</h4>
                              <p className="mt-1 text-xs text-[#5E6670]">Application stage: {candidate.application_status.replace(/_/g, " ")}</p>
                            </div>
                          </div>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-4">
                              <p className="text-xs font-semibold text-[#475569]">ATS match score</p>
                              <p className="mt-1 text-2xl font-bold tabular-nums text-[#18191C]">{formatScreeningScore(candidate.deterministic_score)}</p>
                              {candidate.deterministic_score != null && (
                                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#E5E7EB]" role="progressbar" aria-label="ATS match score" aria-valuemin={0} aria-valuemax={100} aria-valuenow={candidate.deterministic_score}>
                                  <div className="h-full rounded-full bg-[#64748B]" style={{ width: `${Math.max(0, Math.min(100, candidate.deterministic_score))}%` }} />
                                </div>
                              )}
                              <p className="mt-2 text-xs text-[#5E6670]">Skills and keyword coverage</p>
                            </div>
                            <div className="rounded-lg border border-[#C9DDF7] bg-[#F0F6FF] p-4">
                              <p className="flex items-center gap-1.5 text-xs font-semibold text-[#0A65CC]"><Sparkles className="h-3.5 w-3.5" /> AI match score {candidate.scoring_mode === "hybrid_lexical_semantic" ? "(partial)" : ""}</p>
                              <p className="mt-1 text-2xl font-bold tabular-nums text-[#0A65CC]">
                                {candidate.score == null ? "Not scored" : candidate.scoring_mode === "deterministic" ? "Unavailable" : formatScreeningScore(candidate.score)}
                              </p>
                              {candidate.score != null && candidate.scoring_mode !== "deterministic" && (
                                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#DCE8F9]" role="progressbar" aria-label="AI match score" aria-valuemin={0} aria-valuemax={100} aria-valuenow={candidate.score}>
                                  <div className="h-full rounded-full bg-[#0A65CC]" style={{ width: `${Math.max(0, Math.min(100, candidate.score))}%` }} />
                                </div>
                              )}
                              <p className="mt-2 text-xs text-[#475569]">
                                {candidate.scoring_mode === "full_hybrid" ? "Skills, experience and detailed assessment" : candidate.scoring_mode === "hybrid_lexical_semantic" ? "Skills and experience relevance; detailed assessment incomplete" : "No completed AI score"}
                              </p>
                            </div>
                          </div>
                          {candidate.eligibility_status !== "pass" && candidate.score !== null && (
                            <p className="rounded-md bg-amber-50 p-2.5 text-xs font-medium text-amber-900">
                              {candidate.eligibility_status === "fail" ? "A job eligibility requirement was not met." : "Some eligibility information needs manual review."}
                            </p>
                          )}
                          {candidate.score === null ? (
                            <p className="rounded-md bg-amber-50 p-3 text-xs text-amber-800">
                              {candidate.score_status === "requirements_missing" ? "Job requirements need review before this resume can be scored." : candidate.document_validation.message}
                            </p>
                          ) : (
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div>
                                <p className="mb-1 text-xs font-semibold text-[#18191C]">Skills found in resume</p>
                                <div className="flex flex-wrap gap-1.5">
                                  {candidate.matched_keywords.length ? candidate.matched_keywords.map((skill) => (
                                    <span key={skill} className="rounded bg-emerald-50 px-2 py-1 text-[11px] text-emerald-800">{skill}</span>
                                  )) : <span className="text-xs text-[#5E6670]">None evidenced</span>}
                                </div>
                              </div>
                              <div>
                                <p className="mb-1 text-xs font-semibold text-[#18191C]">Required skills not found in resume</p>
                                <div className="flex flex-wrap gap-1.5">
                                  {candidate.missing_keywords.length ? candidate.missing_keywords.map((skill) => (
                                    <span key={skill} className="rounded bg-[#F1F2F4] px-2 py-1 text-[11px] text-[#475569]">{skill}</span>
                                  )) : <span className="text-xs text-[#5E6670]">No listed matching gaps</span>}
                                </div>
                              </div>
                            </div>
                          )}
                          <details className="rounded-md border border-[#E5E7EB] p-3">
                            <summary className="cursor-pointer text-xs font-semibold text-[#0A65CC]">ATS score explanation and eligibility</summary>
                            <div className="mt-3 space-y-3">
                              <p className="text-xs font-semibold text-[#18191C]">
                                Eligibility: {candidate.score === null ? "Review required" : candidate.eligibility_status === "pass" ? "Passed configured checks" : candidate.eligibility_status === "fail" ? "A configured check failed" : "Unknown – manual review"}
                              </p>
                              <ul className="list-disc space-y-1 pl-4 text-xs text-[#5E6670]">
                                {candidate.eligibility_reasons.map((reason, i) => <li key={i}>{reason}</li>)}
                              </ul>
                              {candidate.score !== null && (
                                <p className="text-xs text-[#5E6670]">Required skills: {candidate.breakdown.required_skill_match == null ? "Not assessed" : `${candidate.breakdown.required_skill_match}%`} · Job terms: {candidate.breakdown.job_keyword_coverage == null ? "Not assessed" : `${candidate.breakdown.job_keyword_coverage}%`}</p>
                              )}
                              {Object.entries(candidate.evidence).map(([skill, lines]) => (
                                <div key={skill} className="space-y-1">
                                  <p className="text-xs font-semibold text-[#18191C]">{skill}</p>
                                  {lines.map((line, index) => <blockquote key={index} className="break-words border-l-2 border-[#CEE0F5] pl-3 text-xs leading-relaxed text-[#475569]">{line}</blockquote>)}
                                </div>
                              ))}
                              {Object.keys(candidate.evidence).length === 0 && <p className="text-xs text-[#5E6670]">No matching resume evidence available.</p>}
                            </div>
                          </details>
                          {candidate.rubric_score != null && (
                            <section className="rounded-lg border border-[#C9DDF7] p-4">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <h5 className="text-sm font-semibold text-[#18191C]">AI score explanation</h5>
                                <span className="text-xs font-semibold text-[#0A65CC]">Detailed assessment: {candidate.rubric_score}/100</span>
                              </div>
                              <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                                The AI match combines the ATS score ({formatScreeningScore(candidate.deterministic_score)}), experience relevance ({formatScreeningScore(candidate.semantic_score)}) and detailed assessment ({formatScreeningScore(candidate.rubric_score)}).
                              </p>
                              <p className="mt-1 text-xs leading-relaxed text-[#5E6670]">These explanations interpret the AI ratings and show the supporting resume excerpts. A lower rating describes limited documented evidence, not a lack of ability.</p>
                              <div className="mt-3 space-y-3">
                                {Object.entries(candidate.rubric_criteria || {}).map(([key, criterion]) => (
                                  <div key={key} className="space-y-1 rounded-md bg-[#F8FAFC] p-3">
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="text-xs font-semibold text-[#18191C]">{RUBRIC_LABELS[key] || key.replace(/_/g, " ")}</p>
                                      <p className="text-xs font-bold tabular-nums text-[#18191C]">{criterion.rating}/4</p>
                                    </div>
                                    <p className="text-xs leading-relaxed text-[#475569]">{explainRubricRating(key, criterion.rating)}</p>
                                    {criterion.evidence.map((line, index) => (
                                      <blockquote key={index} className="break-words border-l-2 border-[#CEE0F5] pl-3 text-xs leading-relaxed text-[#475569]">{line}</blockquote>
                                    ))}
                                    {!criterion.evidence.length && <p className="text-xs text-[#5E6670]">No supporting excerpt identified.</p>}
                                  </div>
                                ))}
                              </div>
                            </section>
                          )}
                          {candidate.score !== null && (
                            <details className="rounded-md border border-[#E5E7EB] p-3">
                              <summary className="cursor-pointer text-xs font-semibold text-[#474D6A]">How the scores are calculated</summary>
                              <p className="mt-2 text-xs leading-relaxed text-[#5E6670]">
                                {candidate.scoring_mode === "full_hybrid"
                                  ? "The AI match score uses 40% ATS match, 25% experience relevance and 35% detailed AI assessment. It can be higher or lower than the ATS score."
                                  : candidate.scoring_mode === "hybrid_lexical_semantic"
                                  ? "Partial AI match combines ATS and experience relevance in a 40:25 ratio. The detailed assessment did not complete."
                                  : "Only the ATS match is available; no AI score has been calculated."}
                              </p>
                              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                                {[
                                  { label: "ATS match", value: candidate.deterministic_score },
                                  { label: "Experience relevance", value: candidate.semantic_score },
                                  { label: "Detailed AI assessment", value: candidate.rubric_score },
                                ].map((component) => (
                                  <div key={component.label} className="rounded-md border border-[#E5E7EB] bg-[#F8FAFC] p-2.5">
                                    <p className="text-xs text-[#5E6670]">{component.label}</p>
                                    <p className="mt-1 text-sm font-bold tabular-nums text-[#18191C]">{component.value == null ? "Not assessed" : `${component.value}/100`}</p>
                                  </div>
                                ))}
                              </div>
                            </details>
                          )}
                          <button type="button" disabled={candidate.resume_source === "missing"}
                            onClick={() => void downloadCandidateResume(candidate.application_id, candidate.candidate_name)}
                            className="inline-flex items-center gap-1.5 rounded border border-[#D1D5DB] px-3 py-2 text-xs font-semibold text-[#0A65CC] hover:bg-[#E7F0FA] disabled:opacity-50">
                            <Download className="h-3.5 w-3.5" /> Review resume
                          </button>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      ) : tab === "applicants" ? (
        <div className="max-w-5xl space-y-5">
          {/* View Applications Table — Exact Reference Layout */}
          <div className="overflow-visible rounded-[6px] border border-[#E5E7EB] bg-white">
            <div className="overflow-x-auto lg:overflow-visible">
              <table className="w-full min-w-[700px] text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[#E5E7EB] text-xs font-semibold text-[#18191C]">
                    <th className="w-12 px-5 py-3.5">#</th>
                    <th className="px-4 py-3.5">User name</th>
                    <th className="px-4 py-3.5">Job Title</th>
                    <th className="px-4 py-3.5">Stage</th>
                    <th className="px-4 py-3.5">Resume</th>
                    <th className="w-24 px-5 py-3.5 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {applicants.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-12 text-center text-xs text-[#767F8C]">
                        No applications have been submitted yet.
                      </td>
                    </tr>
                  ) : (
                    applicants.map((a, idx) => (
                      <React.Fragment key={a.id}>
                        <tr className="text-[#474D6A] transition hover:bg-[#F8FAFC]">
                          <td className="px-5 py-3.5 text-[#767F8C]">{idx + 1}</td>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-3">
                              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E7F0FA] text-xs font-bold text-[#0A65CC]">
                                {(a.candidate_name || "C")[0]?.toUpperCase()}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate font-medium text-[#18191C]">{a.candidate_name}</p>
                                <p className="truncate text-[11px] text-[#767F8C]">{a.candidate_email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5">{a.job_title}</td>
                          <td className="px-4 py-3.5">
                            <span
                              className={`inline-flex rounded-[4px] px-2 py-0.5 text-[11px] font-semibold capitalize ${
                                a.status === "shortlisted" || a.status === "selected"
                                  ? "bg-[#E7F0FA] text-[#0A65CC]"
                                  : a.status === "rejected"
                                    ? "bg-red-50 text-red-600"
                                    : "bg-[#F1F2F4] text-[#5E6670]"
                              }`}
                            >
                              {a.status.replace("_", " ")}
                            </span>
                          </td>
                          <td className="px-4 py-3.5">
                            <button
                              type="button"
                              onClick={() => void downloadCandidateResume(a.id, a.candidate_name)}
                              className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#E7F0FA] px-3 py-1.5 text-xs font-semibold text-[#0A65CC] transition hover:bg-[#D5E6FA]"
                            >
                              Resume <Download className="h-3.5 w-3.5" />
                            </button>
                          </td>
                          <td className="relative px-5 py-3.5 text-center">
                            <button
                              type="button"
                              aria-label={`Actions for ${a.candidate_name}`}
                              onClick={() => setOpenActionId(openActionId === a.id ? null : a.id)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-[4px] text-[#5E6670] hover:bg-[#E7F0FA] hover:text-[#0A65CC]"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </button>
                            {openActionId === a.id && (
                              <div className="absolute right-8 top-11 z-30 w-40 rounded-[6px] border border-[#E5E7EB] bg-white py-1.5 text-left shadow-lg">
                                <button
                                  type="button"
                                  disabled={a.status === "withdrawn"}
                                  onClick={() => void quickUpdateStage(a.id, "shortlisted")}
                                  className="block w-full px-4 py-1.5 text-left text-xs font-semibold text-[#0A65CC] hover:bg-[#E7F0FA] disabled:opacity-40"
                                >
                                  Accept
                                </button>
                                <button
                                  type="button"
                                  disabled={a.status === "withdrawn"}
                                  onClick={() => void quickUpdateStage(a.id, "rejected")}
                                  className="block w-full px-4 py-1.5 text-left text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-40"
                                >
                                  Reject
                                </button>
                                <div className="my-1 border-t border-[#E5E7EB]" />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenActionId(null);
                                    setExpandedApplicantId(expandedApplicantId === a.id ? null : a.id);
                                    setReplyTargetId(a.id);
                                    setReplyStage(a.status === "submitted" || !STAGES.some((s) => s.value === a.status) ? "shortlisted" : a.status);
                                  }}
                                  className="block w-full px-4 py-1.5 text-left text-xs font-medium text-[#18191C] hover:bg-[#F5F7FA]"
                                >
                                  Review &amp; Reply
                                </button>
                                <button
                                  type="button"
                                  disabled={a.status === "withdrawn" || a.status === "rejected"}
                                  onClick={() => {
                                    setOpenActionId(null);
                                    setExpandedApplicantId(a.id);
                                    setSchedulingId(schedulingId === a.id ? null : a.id);
                                  }}
                                  className="block w-full px-4 py-1.5 text-left text-xs font-medium text-[#18191C] hover:bg-[#F5F7FA] disabled:opacity-40"
                                >
                                  Schedule Interview
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>

                        {/* Expandable Details, Reply & Interview Drawer */}
                        {(expandedApplicantId === a.id || replyTargetId === a.id || schedulingId === a.id) && (
                          <tr className="bg-[#F8FAFC]">
                            <td colSpan={6} className="px-6 py-4 space-y-3">
                              {a.application_snapshot && (
                                <div className="grid gap-3 text-xs sm:grid-cols-3">
                                  <div className="space-y-1">
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#0A65CC]">Links &amp; Contact</p>
                                    <p className="text-[#474D6A]">{a.application_snapshot.personal?.phone || a.candidate_phone || "—"}</p>
                                    {a.application_snapshot.personal?.linkedin_url && (
                                      <a href={a.application_snapshot.personal.linkedin_url} target="_blank" rel="noreferrer" className="block font-semibold text-[#0A65CC] hover:underline">LinkedIn ↗</a>
                                    )}
                                    {a.application_snapshot.personal?.github_url && (
                                      <a href={a.application_snapshot.personal.github_url} target="_blank" rel="noreferrer" className="block font-semibold text-[#0A65CC] hover:underline">GitHub ↗</a>
                                    )}
                                    {a.application_snapshot.personal?.portfolio_url && (
                                      <a href={a.application_snapshot.personal.portfolio_url} target="_blank" rel="noreferrer" className="block font-semibold text-[#0A65CC] hover:underline">Portfolio ↗</a>
                                    )}
                                  </div>
                                  <div className="space-y-1">
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#0A65CC]">Education</p>
                                    <p className="font-semibold text-[#18191C]">{a.application_snapshot.education?.college_name || "—"}</p>
                                    <p className="text-[#474D6A]">
                                      {[a.application_snapshot.education?.degree, a.application_snapshot.education?.branch].filter(Boolean).join(" · ") || "—"}
                                    </p>
                                  </div>
                                  <div className="space-y-1">
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#0A65CC]">Experience &amp; Skills</p>
                                    <p className="font-semibold capitalize text-[#18191C]">{a.application_snapshot.professional?.experience_level || "fresher"}</p>
                                    {a.application_snapshot.professional?.technical_skills && (
                                      <p className="text-[#474D6A]">{a.application_snapshot.professional.technical_skills}</p>
                                    )}
                                  </div>
                                </div>
                              )}

                              {a.answers && a.answers.length > 0 && (
                                <div className="rounded-[4px] border border-[#E5E7EB] bg-white p-3 text-xs space-y-1.5">
                                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#767F8C]">Candidate Answers</p>
                                  {a.answers.map((ans, i) => (
                                    <div key={i}>
                                      <p className="font-semibold text-[#18191C]">{ans.question}</p>
                                      <p className="text-[#474D6A]">{ans.answer}</p>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {replyTargetId === a.id && (
                                <div className="grid gap-2 sm:grid-cols-12">
                                  <select
                                    value={replyStage}
                                    onChange={(e) => setReplyStage(e.target.value)}
                                    className="sm:col-span-3 rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-2 text-xs font-semibold"
                                  >
                                    {STAGES.map((st) => (
                                      <option key={st.value} value={st.value}>{st.label}</option>
                                    ))}
                                  </select>
                                  <input
                                    value={replyMessage}
                                    onChange={(e) => setReplyMessage(e.target.value)}
                                    placeholder="Reply note emailed to candidate…"
                                    className="sm:col-span-6 rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-2 text-xs"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => void sendApplicantReply(a.id)}
                                    className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 rounded-[4px] bg-[#0A65CC] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0852A6]"
                                  >
                                    <Send className="h-3.5 w-3.5" /> Send &amp; Update
                                  </button>
                                </div>
                              )}

                              {schedulingId === a.id && (
                                <div className="grid gap-2 sm:grid-cols-12">
                                  <input
                                    value={interviewTitle}
                                    onChange={(e) => setInterviewTitle(e.target.value)}
                                    placeholder="Round title"
                                    className="sm:col-span-3 rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-2 text-xs"
                                  />
                                  <input
                                    type="datetime-local"
                                    value={interviewAt}
                                    onChange={(e) => setInterviewAt(e.target.value)}
                                    className="sm:col-span-3 rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-2 text-xs"
                                  />
                                  <input
                                    value={interviewLink}
                                    onChange={(e) => setInterviewLink(e.target.value)}
                                    placeholder="Meeting link (https://...)"
                                    className="sm:col-span-4 rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-2 text-xs"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => void scheduleInterview(a.id)}
                                    className="sm:col-span-2 rounded-[4px] bg-[#18191C] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0A65CC]"
                                  >
                                    Send Invite
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-[#767F8C]">
            <span>Review applicant match evidence?</span>
            <Link href="/recruiter/screening" className="font-semibold text-[#0A65CC] hover:underline">
              Open Smart Screening →
            </Link>
          </div>
        </div>
      ) : (
        <div className="max-w-xl space-y-6">
          {/* Company Logo Card */}
          <div className="rounded-[6px] border border-[#E5E7EB] bg-white p-5">
            <div className="flex flex-wrap items-center gap-4">
              <CompanyLogo
                name={dash?.organization.name || "M"}
                logoUrl={dash?.organization.logo_url}
                size="lg"
                bordered
                className="h-16 w-16 text-xl"
              />
              <div className="min-w-0 flex-1 space-y-1">
                <h2 className="text-base font-bold text-[#18191C]">Company Logo</h2>
                <p className="text-xs text-[#5E6670]">
                  Appears on all your published jobs across the homepage, job listings, and detail pages. PNG, JPG, or WebP · Max 2 MB · Square recommended.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1.5">
                  <label className={`inline-flex items-center gap-1.5 rounded-[4px] bg-[#0A65CC] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#0852A6] ${logoUploading ? "pointer-events-none opacity-60" : "cursor-pointer"}`}>
                    <Upload className="h-3.5 w-3.5" />
                    {logoUploading
                      ? "Uploading…"
                      : dash?.organization.logo_url
                        ? "Change Logo"
                        : "Upload Logo"}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={logoUploading}
                      onChange={handleCompanyLogoUpload}
                      className="sr-only"
                    />
                  </label>
                  {dash?.organization.logo_url && (
                    <button
                      type="button"
                      disabled={logoUploading}
                      onClick={() => void handleCompanyLogoRemove()}
                      className="inline-flex items-center gap-1 rounded-[4px] border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-60"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          <form onSubmit={submitVerification} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3">
              <div>
                <h2 className="text-base font-bold text-[#18191C]">Company Verification</h2>
                <p className="text-xs text-[#5E6670]">Submit official registration details to verify your organization badge.</p>
              </div>
              <span className={`inline-flex items-center gap-1 rounded-[4px] px-2.5 py-1 text-[11px] font-bold uppercase ${
                dash?.organization.verification_status === "verified"
                  ? "bg-[#E7F0FA] text-[#0A65CC]"
                  : "bg-amber-50 text-amber-800"
              }`}>
                <ShieldCheck className="h-3.5 w-3.5" />
                {dash?.organization.verification_status || "Pending"}
              </span>
            </div>
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#18191C]">Registration Number</label>
              <input
                required
                minLength={3}
                value={regRef}
                onChange={(e) => setRegRef(e.target.value)}
                placeholder="CIN / GSTIN / Company Registration Number"
                className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#0A65CC]"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#18191C]">Verification Notes</label>
              <textarea
                required
                minLength={5}
                rows={3}
                value={docNotes}
                onChange={(e) => setDocNotes(e.target.value)}
                placeholder="Official domain confirmation details"
                className="w-full rounded-[4px] border border-[#D1D5DB] bg-white p-3.5 text-sm outline-none focus:border-[#0A65CC]"
              />
            </div>
            <button type="submit" className="rounded-[4px] bg-[#18191C] px-7 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-[#0A65CC]">
              Submit Verification
            </button>
          </form>
        </div>
      )}
        </div>
      </div>
    </div>
  );
}
