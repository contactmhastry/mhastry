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

interface AiShortlistCandidate {
  application_id: string;
  candidate_id: string;
  candidate_name: string;
  candidate_email: string;
  status: string;
  ats_score: number;
  stored_ats_score?: number | null;
  eligibility_passed: boolean;
  eligibility_reasons: string[];
  matched_keywords: string[];
  missing_keywords: string[];
  qualifies: boolean;
  recommended_action: string;
  fairness_note: string;
}

interface AiShortlistResponse {
  job_id: string;
  job_title: string;
  min_ats_score: number;
  keywords_used: string[];
  total_applicants: number;
  qualifying_count: number;
  newly_shortlisted: number;
  apply_shortlist: boolean;
  candidates: AiShortlistCandidate[];
}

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

  // HR AI Resume Shortlist state
  const [shortlistJobId, setShortlistJobId] = useState("");
  const [shortlistMinScore, setShortlistMinScore] = useState(65);
  const [shortlistKeywords, setShortlistKeywords] = useState("");
  const [shortlistLoading, setShortlistLoading] = useState(false);
  const [shortlistResult, setShortlistResult] = useState<AiShortlistResponse | null>(null);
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

  async function runAiShortlist(applyShortlist: boolean) {
    const activeJobId = shortlistJobId || dash?.jobs?.[0]?.id || "";
    if (!activeJobId) {
      setError("Please select a job requisition to execute AI resume shortlisting.");
      return;
    }
    setShortlistLoading(true);
    setError("");
    setNotice("");
    try {
      const keywords = shortlistKeywords
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean);
      const res = await apiFetch<AiShortlistResponse>(`/recruiter/jobs/${activeJobId}/ai-shortlist`, {
        method: "POST",
        body: JSON.stringify({
          min_ats_score: shortlistMinScore,
          keywords,
          apply_shortlist: applyShortlist,
        }),
      });
      setShortlistResult(res);
      if (applyShortlist) {
        setNotice(
          res.newly_shortlisted > 0
            ? `${res.newly_shortlisted} qualifying candidate${res.newly_shortlisted === 1 ? "" : "s"} shortlisted for ${res.job_title}. Individual notifications have been queued.`
            : `No additional candidates in Submitted or Under Review status met the ATS ≥ ${res.min_ats_score}/100 threshold.`
        );
        await loadAll();
      } else {
        setNotice(
          `Evaluated ${res.total_applicants} applicant${res.total_applicants === 1 ? "" : "s"} for ${res.job_title}. ${res.qualifying_count} satisfy the ATS ≥ ${res.min_ats_score} and mandatory eligibility criteria.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to complete AI resume shortlisting.");
    } finally {
      setShortlistLoading(false);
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
    { k: "opportunities", label: "Hackathons", href: "/recruiter/opportunities", icon: Trophy },
    { k: "screening", label: "AI Talent Screening", href: "/recruiter/screening", icon: Sparkles },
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
              href="/ai?agent=hiring-insights&prompt=Summarize%20my%20organization%20hiring%20pipeline%20and%20suggest%20next%20steps"
              className="hidden lg:flex items-center gap-3 px-6 py-2.5 text-[13px] font-medium text-[#474D6A] hover:bg-[#F5F7FA] hover:text-[#18191C]"
            >
              <Sparkles className="h-[17px] w-[17px] text-[#0A65CC]" strokeWidth={1.8} />
              <span>AI Assistant</span>
            </Link>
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
            <Link
              href="/ai?agent=jd-assistant&prompt=Draft%20a%20clear%20job%20description%20with%20responsibilities%20and%20skills%20for%20our%20open%20role"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0A65CC] hover:underline"
            >
              <Sparkles className="h-3.5 w-3.5" /> Draft JD with MHAstry AI
            </Link>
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
              <p className="mt-2 font-bold text-[#18191C]">Add a job first to run AI Talent Screening.</p>
              <Link
                href="/recruiter/post-job"
                className="mt-4 inline-flex items-center gap-1.5 rounded-[4px] bg-[#18191C] px-6 py-2 text-xs font-semibold text-white hover:bg-[#0A65CC]"
              >
                Add Job
              </Link>
            </div>
          ) : (
            <section className="rounded-[6px] border border-[#E5E7EB] bg-white p-6 space-y-5">
              <div className="border-b border-[#E5E7EB] pb-4">
                <div className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#E7F0FA] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#0A65CC]">
                  <Sparkles className="h-3.5 w-3.5" /> AI Talent Screening
                </div>
                <h2 className="mt-2 text-lg font-bold text-[#18191C]">Rank &amp; Shortlist Candidates by ATS Alignment</h2>
                <p className="mt-1 text-xs text-[#5E6670]">
                  Advisory evaluation only. Mandatory eligibility criteria are verified independently, and no candidate is automatically rejected.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-12">
                <label className="sm:col-span-4 space-y-1.5">
                  <span className="text-xs font-semibold text-[#18191C]">Job Posting</span>
                  <select
                    value={shortlistJobId || dash.jobs[0]?.id || ""}
                    onChange={(e) => {
                      setShortlistJobId(e.target.value);
                      setShortlistResult(null);
                    }}
                    className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-2 text-xs font-semibold text-[#18191C] outline-none focus:border-[#0A65CC]"
                  >
                    {dash.jobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.title}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="sm:col-span-5 space-y-1.5">
                  <span className="text-xs font-semibold text-[#18191C]">Additional Keywords (Optional)</span>
                  <input
                    type="text"
                    value={shortlistKeywords}
                    onChange={(e) => setShortlistKeywords(e.target.value)}
                    placeholder="Comma-separated criteria"
                    className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-2 text-xs outline-none focus:border-[#0A65CC]"
                  />
                </label>

                <label className="sm:col-span-3 space-y-1.5">
                  <span className="flex items-center justify-between text-xs font-semibold text-[#18191C]">
                    <span>Min ATS Score</span>
                    <span className="font-mono text-[#0A65CC]">{shortlistMinScore}</span>
                  </span>
                  <input
                    type="range"
                    min={40}
                    max={95}
                    step={5}
                    value={shortlistMinScore}
                    onChange={(e) => setShortlistMinScore(Number(e.target.value))}
                    className="mt-2 w-full accent-[#0A65CC]"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={shortlistLoading}
                  onClick={() => void runAiShortlist(false)}
                  className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#0A65CC] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0852A6] disabled:opacity-60"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {shortlistLoading ? "Evaluating Applicants…" : "Evaluate & Rank Applicants"}
                </button>
                {shortlistResult && shortlistResult.qualifying_count > 0 && (
                  <button
                    type="button"
                    disabled={shortlistLoading}
                    onClick={() => void runAiShortlist(true)}
                    className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#18191C] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0A65CC] disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Shortlist Qualifying ({shortlistResult.qualifying_count})
                  </button>
                )}
              </div>

              {shortlistResult && (
                <div className="overflow-x-auto rounded-[6px] border border-[#E5E7EB]">
                  {shortlistResult.candidates.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#767F8C]">
                      No submitted applications are available for this requisition.
                    </p>
                  ) : (
                    <table className="w-full min-w-[640px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#E5E7EB] text-[11px] font-semibold text-[#18191C]">
                          <th className="px-4 py-3">Candidate</th>
                          <th className="px-4 py-3">ATS Match</th>
                          <th className="px-4 py-3">Eligibility</th>
                          <th className="px-4 py-3">Matched</th>
                          <th className="px-4 py-3">Missing</th>
                          <th className="px-4 py-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E7EB]">
                        {shortlistResult.candidates.map((c) => (
                          <tr key={c.application_id} className="hover:bg-[#F8FAFC]">
                            <td className="px-4 py-3">
                              <p className="font-semibold text-[#18191C]">{c.candidate_name}</p>
                              <p className="text-[11px] text-[#767F8C]">{c.candidate_email}</p>
                            </td>
                            <td className="px-4 py-3 font-mono font-bold text-[#0A65CC]">{c.ats_score}/100</td>
                            <td className="px-4 py-3">
                              <span className={`rounded-[4px] px-2 py-0.5 text-[10px] font-bold uppercase ${c.eligibility_passed ? "bg-[#E7F0FA] text-[#0A65CC]" : "bg-rose-50 text-rose-700"}`}>
                                {c.eligibility_passed ? "Eligible" : "Check"}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap gap-1">
                                {c.matched_keywords.length === 0 ? "—" : c.matched_keywords.slice(0, 5).map((kw) => (
                                  <span key={kw} className="rounded bg-[#E7F0FA] px-1.5 py-0.5 text-[10px] font-medium text-[#0A65CC]">{kw}</span>
                                ))}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap gap-1">
                                {c.missing_keywords.length === 0 ? "None" : c.missing_keywords.slice(0, 4).map((kw) => (
                                  <span key={kw} className="rounded bg-[#F1F2F4] px-1.5 py-0.5 text-[10px] font-medium text-[#5E6670]">{kw}</span>
                                ))}
                              </div>
                            </td>
                            <td className="px-4 py-3 uppercase text-[10px] font-bold text-[#474D6A]">{c.status.replace("_", " ")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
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
            <span>Need automated ATS keyword ranking?</span>
            <Link href="/recruiter/screening" className="font-semibold text-[#0A65CC] hover:underline">
              Open AI Talent Screening →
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
