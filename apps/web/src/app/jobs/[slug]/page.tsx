"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Bookmark,
  BriefcaseBusiness,
  Calendar,
  CheckCircle2,
  Clock,
  GraduationCap,
  MapPin,
  Rocket,
  Share2,
  Sparkles,
  XCircle,
} from "lucide-react";
import { apiFetch, type JobItem } from "@/lib/api";
import { useAuth } from "@/components/AuthContext";
import { JobApplicationForm } from "@/components/JobApplicationForm";

function formatLabel(value: string): string {
  return value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function parseBulletLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter(Boolean);
}

export default function JobDetailPage() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const [job, setJob] = useState<JobItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [autoApplying, setAutoApplying] = useState(false);
  const [appliedMsg, setAppliedMsg] = useState("");
  const [saved, setSaved] = useState(false);
  const [saveNotice, setSaveNotice] = useState("");
  const [showApplyForm, setShowApplyForm] = useState(true);
  const [pendingPreview, setPendingPreview] = useState<{
    approval_id: string;
    job_title: string;
    company_name: string;
    ats_score: number;
    resume_title?: string | null;
    resume_preview?: string | null;
    answers: Record<string, string>;
    payload_hash?: string | null;
    expires_at?: string | null;
  } | null>(null);
  const [submittingApproval, setSubmittingApproval] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const data = await apiFetch<JobItem>(`/jobs/${params.slug}`, { skipAuth: true });
        if (active) setJob(data);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Job not found.");
      } finally {
        if (active) setLoading(false);
      }
    }
    if (params.slug) void load();
    return () => {
      active = false;
    };
  }, [params.slug]);

  async function handleSaveJob() {
    if (!job) return;
    if (!user) {
      router.push(`/login?next=/jobs/${job.slug || job.id}`);
      return;
    }
    try {
      const res = await apiFetch<{ saved: boolean }>(`/saved-jobs/${job.id}`, { method: "POST" });
      setSaved(res.saved);
      setSaveNotice(res.saved ? "Saved to your Saved Jobs." : "Removed from Saved Jobs.");
      setTimeout(() => setSaveNotice(""), 2500);
    } catch (err) {
      setSaveNotice(err instanceof Error ? err.message : "Could not update saved state.");
      setTimeout(() => setSaveNotice(""), 2500);
    }
  }

  function scrollToApply() {
    if (!job) return;
    if (!user) {
      router.push(`/login?next=/jobs/${job.slug || job.id}`);
      return;
    }
    setShowApplyForm(true);
    document.getElementById("apply-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function handlePrepareAiApplication() {
    if (!job) return;
    setAutoApplying(true);
    setError("");
    setAppliedMsg("");
    setPendingPreview(null);
    try {
      const res = await apiFetch<{
        approval_id: string;
        job_title: string;
        company_name: string;
        ats_score: number;
        resume_title?: string | null;
        resume_preview?: string | null;
        answers: Record<string, string>;
        payload_hash?: string | null;
        expires_at?: string | null;
      }>("/agent/auto-apply", {
        method: "POST",
        body: JSON.stringify({
          job_id: job.id,
        }),
      });
      setPendingPreview(res);
      document.getElementById("apply-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not prepare AI application preview.");
    } finally {
      setAutoApplying(false);
    }
  }

  async function handleApprovalDecision(approve: boolean) {
    if (!pendingPreview) return;
    setSubmittingApproval(true);
    setError("");
    try {
      const res = await apiFetch<{
        approval_id: string;
        application_id?: string | null;
        status: string;
      }>(`/agent/approvals/${pendingPreview.approval_id}/${approve ? "approve" : "reject"}`, {
        method: "POST",
        ...(approve ? { body: JSON.stringify({ payload_hash: pendingPreview.payload_hash || null }) } : {}),
      });
      if (approve) {
        if (res.application_id && res.status === "submitted") {
          setAppliedMsg(
            `Application submitted & confirmed (ID: ${res.application_id.slice(0, 8)}). Track progress in Candidate Hub.`
          );
          setPendingPreview(null);
        } else {
          setError("Application submission was not confirmed by the server. Please check Candidate Hub.");
        }
      } else {
        setPendingPreview(null);
        setError("Draft application rejected. Nothing was submitted.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approval action failed.");
    } finally {
      setSubmittingApproval(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="h-24 animate-pulse rounded-xl bg-[#F5F6F8]" />
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <div className="h-96 animate-pulse rounded-xl bg-[#F5F6F8] lg:col-span-8" />
          <div className="space-y-4 lg:col-span-4">
            <div className="h-28 animate-pulse rounded-xl bg-[#F5F6F8]" />
            <div className="h-44 animate-pulse rounded-xl bg-[#F5F6F8]" />
            <div className="h-48 animate-pulse rounded-xl bg-[#F5F6F8]" />
          </div>
        </div>
      </div>
    );
  }

  if (!job) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-14">
        <div className="rounded-xl border border-[#E4E5E8] bg-white p-10 text-center">
          <p className="text-lg font-bold text-[#18191C]">{error || "Job not found"}</p>
          <Link
            href="/jobs"
            className="mt-4 inline-flex items-center gap-1.5 rounded-[6px] bg-[#0A65CC] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0852A6]"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Verified Jobs
          </Link>
        </div>
      </div>
    );
  }

  const minCgpa = job.eligibility_rules?.min_cgpa as number | string | undefined;
  const respBullets = job.responsibilities ? parseBulletLines(job.responsibilities) : [];
  const expText =
    typeof job.experience_min_months === "number"
      ? job.experience_min_months === 0
        ? "Entry level / Fresher"
        : `${job.experience_min_months}+ months`
      : "All levels";

  const hasSalary = Boolean(job.salary_min || job.salary_max);
  const salaryLabel = hasSalary
    ? `${job.currency || "INR"} ${job.salary_min ? Number(job.salary_min).toLocaleString("en-IN") : "—"} – ${
        job.salary_max ? Number(job.salary_max).toLocaleString("en-IN") : "—"
      }`
    : "Competitive";

  return (
    <div className="bg-[#F8FAFC] min-h-[calc(100vh-72px)]">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        {/* Top Breadcrumb + Share */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#767F8C]">
            <Link href="/jobs" className="hover:text-[#0A65CC]">Jobs</Link>
            <span>/</span>
            <span className="capitalize">{formatLabel(job.work_mode || "remote")}</span>
            <span>/</span>
            <span className="max-w-[240px] truncate text-[#5E6670] sm:max-w-md">{job.title}</span>
          </nav>

          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined" && navigator.clipboard) {
                void navigator.clipboard.writeText(window.location.href).then(() => {
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 2000);
                });
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#E4E5E8] bg-white px-3 py-1.5 text-xs font-semibold text-[#5E6670] transition hover:border-[#0A65CC] hover:text-[#0A65CC]"
          >
            <Share2 className="h-3.5 w-3.5" />
            {copiedLink ? "Link Copied" : "Share Role"}
          </button>
        </div>

        {/* Reference-Style Job Header */}
        <header className="mt-5 pb-7 border-b border-[#E4E5E8] min-w-0">
          <h1 className="text-3xl font-extrabold tracking-tight text-[#18191C] sm:text-4xl [overflow-wrap:anywhere]">
            {job.title}
          </h1>

          <div className="mt-4 flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-[#E4E5E8] bg-[#E7F0FA] text-lg font-extrabold text-[#0A65CC]">
              {(job.company_name || "M")[0]?.toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-bold text-[#18191C]">{job.company_name}</p>
                {job.company_verified && <BadgeCheck className="h-4 w-4 text-[#0A65CC]" />}
              </div>
              <p className="mt-0.5 text-xs text-[#5E6670]">
                {formatLabel(job.work_mode)} · {formatLabel(job.employment_type)} · {expText}
                {job.city ? ` · ${job.city}` : ""}
              </p>
            </div>
          </div>

          {/* Primary Action Bar */}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={scrollToApply}
              className="rounded-[6px] bg-[#0A65CC] px-8 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0852A6]"
            >
              Apply for this job
            </button>
            <button
              type="button"
              onClick={() => void handleSaveJob()}
              className={`inline-flex items-center gap-2 rounded-[6px] border px-5 py-2.5 text-sm font-semibold transition ${
                saved
                  ? "border-[#0A65CC] bg-[#E7F0FA] text-[#0A65CC]"
                  : "border-[#E4E5E8] bg-white text-[#18191C] hover:border-[#0A65CC] hover:text-[#0A65CC]"
              }`}
            >
              <Bookmark className={`h-4 w-4 ${saved ? "fill-[#0A65CC]" : ""}`} />
              {saved ? "Saved" : "Save job"}
            </button>
            <Link
              href={`/ai?agent=resume-optimizer&jobId=${encodeURIComponent(job.id)}&prompt=${encodeURIComponent(`Check my resume ATS score and design a tailored resume for "${job.title}" at ${job.company_name}.`)}`}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#CEE0F5] bg-[#E7F0FA]/70 px-4 py-2.5 text-sm font-semibold text-[#0A65CC] transition hover:bg-[#E7F0FA]"
            >
              <Sparkles className="h-4 w-4" />
              Tailor in MHAstry AI
            </Link>
            {saveNotice && (
              <span className="text-xs font-semibold text-[#0A65CC]">{saveNotice}</span>
            )}
          </div>
        </header>

        {/* Main 2-Column Reference Layout */}
        <div className="mt-7 grid items-start gap-6 lg:grid-cols-12">
          {/* Left Main Content Card (8 cols) */}
          <div className="min-w-0 overflow-hidden rounded-xl border border-[#E4E5E8] bg-white p-6 sm:p-8 lg:col-span-8 divide-y divide-[#EDEFF5]">
            {/* About the role */}
            <section className="pb-7 min-w-0">
              <h2 className="text-lg font-bold text-[#18191C]">About the role</h2>
              <p className="mt-3 whitespace-pre-line break-words [overflow-wrap:anywhere] text-sm leading-[1.75] text-[#474D6A]">
                {job.description}
              </p>
            </section>

            {/* What you'll do */}
            {respBullets.length > 0 && (
              <section className="py-7 min-w-0">
                <h2 className="text-lg font-bold text-[#18191C]">What you&apos;ll do</h2>
                <ul className="mt-3.5 space-y-2.5 text-sm leading-relaxed text-[#474D6A]">
                  {respBullets.map((line, i) => (
                    <li key={i} className="flex min-w-0 items-start gap-2.5">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0A65CC]" />
                      <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{line}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* What we're looking for */}
            <section className="py-7 min-w-0">
              <h2 className="text-lg font-bold text-[#18191C]">What we&apos;re looking for</h2>
              <ul className="mt-3.5 space-y-2.5 text-sm leading-relaxed text-[#474D6A]">
                {job.education_criteria && (
                  <li className="flex min-w-0 items-start gap-2.5">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0A65CC]" />
                    <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{job.education_criteria}</span>
                  </li>
                )}
                {minCgpa && (
                  <li className="flex items-start gap-2.5">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0A65CC]" />
                    <span>Minimum academic standing: <strong>{minCgpa} CGPA</strong></span>
                  </li>
                )}
                {job.graduation_years && job.graduation_years.length > 0 && (
                  <li className="flex items-start gap-2.5">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0A65CC]" />
                    <span>Eligible graduation batches: <strong>{job.graduation_years.join(", ")}</strong></span>
                  </li>
                )}
                <li className="flex items-start gap-2.5">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0A65CC]" />
                  <span>Experience requirement: <strong>{expText}</strong></span>
                </li>
              </ul>

              {(job.required_skills.length > 0 || job.preferred_skills.length > 0) && (
                <div className="mt-5 flex flex-wrap gap-2">
                  {job.required_skills.map((s) => (
                    <span
                      key={s}
                      className="rounded-md border border-[#CFE0FF] bg-[#E7F0FA] px-3 py-1 text-xs font-semibold text-[#0A65CC]"
                    >
                      {s}
                    </span>
                  ))}
                  {job.preferred_skills.map((s) => (
                    <span
                      key={s}
                      className="rounded-md border border-[#E4E5E8] bg-[#F5F6F8] px-3 py-1 text-xs font-medium text-[#5E6670]"
                    >
                      {s} (Preferred)
                    </span>
                  ))}
                </div>
              )}
            </section>

            {/* Direct Application Form & AI Tailor-and-Review */}
            <section id="apply-section" className="pt-7 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-[#18191C]">Apply to {job.company_name}</h2>
                  <p className="mt-0.5 text-xs text-[#5E6670]">
                    Submit directly with your verified resume, or prepare an AI-tailored preview first.
                  </p>
                </div>
                {user && !appliedMsg && (
                  <button
                    type="button"
                    disabled={autoApplying || !user.email_verified}
                    title={!user.email_verified ? "Verify your email before applying" : undefined}
                    onClick={() => void handlePrepareAiApplication()}
                    className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#0A65CC] bg-[#E7F0FA] px-4 py-2 text-xs font-bold text-[#0A65CC] transition hover:bg-[#0A65CC] hover:text-white disabled:opacity-50"
                  >
                    <Rocket className="h-3.5 w-3.5" />
                    {autoApplying ? "Preparing Preview..." : "Tailor & Review with AI"}
                  </button>
                )}
              </div>

              {pendingPreview && !appliedMsg && (
                <div className="rounded-xl border-2 border-amber-300 bg-amber-50/70 p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800">
                        Review Required — Not Submitted Yet
                      </p>
                      <p className="text-sm font-bold text-[#18191C]">
                        {pendingPreview.job_title} · {pendingPreview.company_name}
                      </p>
                    </div>
                    <span className="rounded-lg bg-emerald-50 px-2 py-0.5 font-mono font-bold text-emerald-700">
                      ATS {pendingPreview.ats_score}/100
                    </span>
                  </div>
                  {pendingPreview.resume_preview && (
                    <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg border border-amber-200 bg-white p-2.5 font-sans text-[#474D6A]">
                      {pendingPreview.resume_preview}
                    </pre>
                  )}
                  {pendingPreview.answers && Object.keys(pendingPreview.answers).length > 0 && (
                    <div className="space-y-1.5">
                      {Object.entries(pendingPreview.answers).map(([q, a]) => (
                        <div key={q} className="rounded-lg border border-amber-200 bg-white p-2">
                          <p className="font-semibold text-[#18191C]">{q}</p>
                          <p className="mt-0.5 text-[#5E6670]">{a}</p>
                        </div>
                      ))}
                    </div>
                  )}
                  {pendingPreview.payload_hash && (
                    <p className="font-mono text-[10px] text-[#767F8C]">
                      Integrity hash: {pendingPreview.payload_hash.slice(0, 12)}…
                      {pendingPreview.expires_at ? ` · Expires ${new Date(pendingPreview.expires_at).toLocaleString()}` : ""}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={submittingApproval}
                      onClick={() => void handleApprovalDecision(true)}
                      className="inline-flex items-center gap-1 rounded-[6px] bg-[#0A65CC] px-4 py-2 font-bold text-white hover:bg-[#0852A6] disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {submittingApproval ? "Submitting..." : "Approve & Submit"}
                    </button>
                    <button
                      type="button"
                      disabled={submittingApproval}
                      onClick={() => void handleApprovalDecision(false)}
                      className="inline-flex items-center gap-1 rounded-[6px] border border-slate-300 bg-white px-3 py-2 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </button>
                  </div>
                </div>
              )}

              {appliedMsg ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-semibold text-emerald-800 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{appliedMsg}</span>
                  </div>
                  <Link href="/dashboard/applications" className="inline-block font-bold text-[#0A65CC] underline">
                    Track Application Status →
                  </Link>
                </div>
              ) : !user ? (
                <div className="rounded-xl border border-[#E4E5E8] bg-[#F5F6F8] p-6 text-center">
                  <p className="text-sm font-semibold text-[#18191C]">
                    Sign in to submit your application to {job.company_name}
                  </p>
                  <Link
                    href={`/login?next=/jobs/${job.slug || job.id}`}
                    className="mt-3 inline-flex rounded-[6px] bg-[#0A65CC] px-6 py-2.5 text-xs font-bold text-white transition hover:bg-[#0852A6]"
                  >
                    Sign in to Apply
                  </Link>
                </div>
              ) : showApplyForm ? (
                <JobApplicationForm
                  jobId={job.id}
                  companyName={job.company_name}
                  onSubmitted={(msg) => setAppliedMsg(msg)}
                />
              ) : null}

              {error && !appliedMsg && (
                <p className="text-xs font-semibold text-red-600">{error}</p>
              )}
            </section>
          </div>

          {/* Right Sidebar — 3 Crisp Stacked Reference Cards (4 cols) */}
          <aside className="space-y-5 lg:col-span-4 lg:sticky lg:top-24">
            {/* 1. Salary Card */}
            <div className="rounded-xl border border-[#E4E5E8] bg-white p-6">
              <p className="text-xl font-extrabold tracking-tight text-[#18191C]">
                {salaryLabel}
                {hasSalary && (
                  <span className="ml-1 text-sm font-semibold text-[#5E6670]">/ year</span>
                )}
              </p>
              <span className="mt-2.5 inline-block rounded-[4px] bg-[#F1F2F4] px-2.5 py-1 text-[11px] font-medium text-[#5E6670]">
                {hasSalary ? "Estimated salary range" : "Compensation discussed during interview"}
              </span>
            </div>

            {/* 2. Role Highlights / Benefits Card */}
            <div className="rounded-xl border border-[#E4E5E8] bg-white p-6">
              <h3 className="text-base font-bold text-[#18191C]">Role highlights</h3>
              <ul className="mt-4 space-y-3.5 text-sm text-[#474D6A]">
                <li className="flex items-center gap-3">
                  <Clock className="h-4 w-4 shrink-0 text-[#0A65CC]" />
                  <span>{formatLabel(job.work_mode)} flexibility</span>
                </li>
                <li className="flex items-center gap-3">
                  <BriefcaseBusiness className="h-4 w-4 shrink-0 text-[#0A65CC]" />
                  <span>{formatLabel(job.employment_type)} position</span>
                </li>
                <li className="flex items-center gap-3">
                  <GraduationCap className="h-4 w-4 shrink-0 text-[#0A65CC]" />
                  <span>{expText}</span>
                </li>
                <li className="flex items-center gap-3">
                  <MapPin className="h-4 w-4 shrink-0 text-[#0A65CC]" />
                  <span>{job.city || job.country}</span>
                </li>
                {job.deadline_at && (
                  <li className="flex items-center gap-3">
                    <Calendar className="h-4 w-4 shrink-0 text-[#0A65CC]" />
                    <span>Apply by {new Date(job.deadline_at).toLocaleDateString()}</span>
                  </li>
                )}
              </ul>
            </div>

            {/* 3. Company Info Card */}
            <div className="overflow-hidden rounded-xl border border-[#E4E5E8] bg-white">
              <div className="p-6">
                <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-[#E4E5E8] bg-[#E7F0FA] text-lg font-extrabold text-[#0A65CC]">
                  {(job.company_name || "M")[0]?.toUpperCase()}
                </div>
                <h3 className="mt-4 text-base font-bold text-[#18191C]">{job.company_name}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#5E6670]">
                  Hiring verified talent through MHAstry™ with structured screening, transparent feedback,
                  and human-led final decisions.
                </p>
                <span className="mt-3 inline-block rounded-[4px] bg-[#F1F2F4] px-2.5 py-0.5 text-[11px] font-medium text-[#5E6670]">
                  Employer
                </span>
                <div className="mt-4">
                  <Link
                    href={`/jobs?q=${encodeURIComponent(job.company_name)}`}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#0A65CC] hover:underline"
                  >
                    View company roles <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
              {job.company_verified && (
                <div className="flex items-center gap-2 border-t border-[#EDEFF5] bg-[#F8FAFC] px-6 py-3.5 text-xs font-semibold text-[#474D6A]">
                  <BadgeCheck className="h-4 w-4 text-[#0A65CC]" />
                  <span>Employer profile verified</span>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
