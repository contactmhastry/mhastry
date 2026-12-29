"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  BriefcaseBusiness,
  CheckCircle2,
  GraduationCap,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { useAuth } from "@/components/AuthContext";
import {
  apiFetch,
  type ApplicationItem,
  type JobItem,
  type OpportunityApplicationItem,
} from "@/lib/api";
import { useRealtimeTopics } from "@/lib/realtime";

interface StudentProfileData {
  id: string;
  email: string;
  phone?: string | null;
  full_name: string;
  email_verified: boolean;
  college_name?: string | null;
  headline?: string | null;
  bio?: string | null;
  degree?: string | null;
  branch?: string | null;
  graduation_year?: number | null;
  cgpa?: number | null;
  skills: string[];
  preferred_roles: string[];
  preferred_locations: string[];
  completion_percent: number;
  profile_verification?: {
    student_verified: boolean;
    status: string;
  };
}

export type CandidateRouteTab = "overview" | "applications" | "saved";

export default function CandidateDashboardPage({ routeTab = "overview" }: { routeTab?: CandidateRouteTab }) {
  const { user, loading: authLoading } = useAuth();
  const tab = routeTab;
  const [profile, setProfile] = useState<StudentProfileData | null>(null);
  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [oppApplications, setOppApplications] = useState<OpportunityApplicationItem[]>([]);
  const [savedJobs, setSavedJobs] = useState<JobItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  // Editable profile form state
  const [headline, setHeadline] = useState("");
  const [phone, setPhone] = useState("");
  const [collegeName, setCollegeName] = useState("");
  const [degree, setDegree] = useState("");
  const [branch, setBranch] = useState("");
  const [gradYear, setGradYear] = useState("");
  const [skillsCsv, setSkillsCsv] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [verifyingId, setVerifyingId] = useState(false);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [prof, appList, oppAppList, savedList] = await Promise.all([
        apiFetch<StudentProfileData>("/profiles/me"),
        apiFetch<ApplicationItem[]>("/applications").catch(() => []),
        apiFetch<OpportunityApplicationItem[]>("/opportunities/me/applications").catch(() => []),
        apiFetch<JobItem[]>("/saved-jobs").catch(() => []),
      ]);
      setProfile(prof);
      setHeadline(prof.headline || "");
      setPhone(prof.phone || "");
      setCollegeName(prof.college_name || "");
      setDegree(prof.degree || "");
      setBranch(prof.branch || "");
      setGradYear(prof.graduation_year ? String(prof.graduation_year) : "");
      setSkillsCsv((prof.skills || []).join(", "));
      setApplications(appList);
      setOppApplications(oppAppList);
      setSavedJobs(savedList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load student hub.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useRealtimeTopics(user ? [`user:${user.id}`] : [], (msg) => {
    if (
      [
        "application.created",
        "application.updated",
        "interview.scheduled",
        "opportunity.applied",
        "opportunity.application_updated",
      ].includes(msg.event)
    ) {
      if (msg.event === "interview.scheduled") {
        setNotice(`New interview scheduled: ${String(msg.payload?.title || "Interview")}`);
      } else if (msg.event === "application.updated") {
        setNotice(`Application status updated to ${String(msg.payload?.status || "").replace("_", " ")}`);
      } else if (msg.event === "opportunity.application_updated") {
        setNotice(`Program application status updated to ${String(msg.payload?.status || "").replace("_", " ")}`);
      }
      void loadAll();
    }
  });

  useEffect(() => {
    if (!user) return;
    let active = true;
    async function init() {
      try {
        const [prof, appList, oppAppList, savedList] = await Promise.all([
          apiFetch<StudentProfileData>("/profiles/me"),
          apiFetch<ApplicationItem[]>("/applications").catch(() => []),
          apiFetch<OpportunityApplicationItem[]>("/opportunities/me/applications").catch(() => []),
          apiFetch<JobItem[]>("/saved-jobs").catch(() => []),
        ]);
        if (!active) return;
        setProfile(prof);
        setHeadline(prof.headline || "");
        setPhone(prof.phone || "");
        setCollegeName(prof.college_name || "");
        setDegree(prof.degree || "");
        setBranch(prof.branch || "");
        setGradYear(prof.graduation_year ? String(prof.graduation_year) : "");
        setSkillsCsv((prof.skills || []).join(", "));
        setApplications(appList);
        setOppApplications(oppAppList);
        setSavedJobs(savedList);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Could not load student hub.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [user]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setNotice("");
    setError("");
    try {
      const skills = skillsCsv
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      await apiFetch("/profiles/me", {
        method: "PUT",
        body: JSON.stringify({
          headline: headline.trim() || null,
          phone: phone.trim() || null,
          college_name: collegeName.trim() || null,
          degree: degree.trim() || null,
          branch: branch.trim() || null,
          graduation_year: gradYear ? Number(gradYear) : null,
          skills,
          onboarding_completed: true,
        }),
      });
      setNotice("Profile updated successfully.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save profile.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function withdrawApp(appId: string) {
    try {
      await apiFetch(`/applications/${appId}/withdraw`, { method: "POST" });
      setNotice("Application withdrawn.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not withdraw application.");
    }
  }

  async function withdrawOppApp(appId: string) {
    try {
      await apiFetch(`/opportunities/applications/${appId}/withdraw`, { method: "POST" });
      setNotice("Program application withdrawn.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not withdraw program application.");
    }
  }

  async function submitStudentVerification(file: File) {
    setVerifyingId(true);
    setError("");
    setNotice("");
    try {
      const form = new FormData();
      form.append("verification_kind", "student_status");
      form.append("verification_method", "student_id_document");
      form.append("evidence", file);
      await apiFetch("/verification/profile", { method: "POST", body: form });
      setNotice("Verification document uploaded for administrative review.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit student verification.");
    } finally {
      setVerifyingId(false);
    }
  }

  if (authLoading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-10">
        <div className="h-72 animate-pulse rounded-3xl bg-white" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-14 text-center">
        <div className="rounded-3xl border border-[#DCE6F5] bg-white p-8">
          <GraduationCap className="mx-auto h-10 w-10 text-[#075BCC]" />
          <h1 className="mt-3 text-2xl font-extrabold text-[#061A48]">Candidate Hub</h1>
          <p className="mt-1 text-sm text-[#5A6B8C]">
            Sign in with your account to manage your profile, applications, saved jobs, and MHAstry AI.
          </p>
          <Link
            href="/login?role=student&next=/dashboard"
            className="mastry-ribbon-gradient mt-5 inline-block rounded-xl px-5 py-2.5 text-sm font-bold text-white"
          >
            Sign in as Candidate
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Top Banner */}
      <div className="flex flex-col gap-4 rounded-3xl border border-[#DCE6F5] bg-white p-6 shadow-xs md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-[#EFF7FF] px-2.5 py-1 text-[11px] font-bold uppercase text-[#075BCC]">
              Candidate Hub
            </span>
            {profile?.profile_verification?.student_verified && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                <BadgeCheck className="h-3.5 w-3.5" /> Verified Candidate
              </span>
            )}
          </div>
          <h1 className="mt-2 text-2xl font-extrabold text-[#061A48]">
            Welcome back, {user.full_name}
          </h1>
          <p className="text-xs text-[#5A6B8C]">
            Profile completion:{" "}
            <strong className="font-mono text-[#075BCC]">{profile?.completion_percent ?? 0}%</strong> ·{" "}
            {applications.length + oppApplications.length} applications · {savedJobs.length} saved jobs
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/ai"
            className="mastry-ribbon-gradient inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow-sm"
          >
            <Sparkles className="h-4 w-4" />
            Launch MHAstry AI
          </Link>
          <Link
            href="/jobs"
            className="inline-flex items-center gap-2 rounded-xl border border-[#DCE6F5] bg-[#F8FAFE] px-4 py-2.5 text-xs font-bold text-[#061A48] hover:bg-[#EFF7FF]"
          >
            <BriefcaseBusiness className="h-4 w-4 text-[#075BCC]" />
            Explore Positions
          </Link>
        </div>
      </div>

      {/* Navigation */}
      <div className="mt-6 flex flex-wrap gap-2">
        {(
          [
            ["overview", "Profile & Skills", "/dashboard"],
            ["applications", `Applications (${applications.length + oppApplications.length})`, "/dashboard/applications"],
            ["saved", `Saved Jobs (${savedJobs.length})`, "/dashboard/saved"],
          ] as const
        ).map(([key, label, href]) => (
          <Link
            key={key}
            href={href}
            className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === key
                ? "bg-[#061A48] text-white"
                : "border border-[#DCE6F5] bg-white text-[#495A7A] hover:bg-[#EFF7FF]"
            }`}
          >
            {label}
          </Link>
        ))}
      </div>

      {notice && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4" /> {notice}
        </div>
      )}
      {error && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="mt-6 h-64 animate-pulse rounded-3xl bg-white" />
      ) : tab === "overview" ? (
        <form
          onSubmit={saveProfile}
          className="mt-6 grid gap-6 rounded-3xl border border-[#DCE6F5] bg-white p-6 shadow-xs md:grid-cols-2"
        >
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#495A7A]">
              Headline
            </label>
            <input
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder="e.g. Software Engineer · Product Analyst · Recent Graduate"
              className="mt-1.5 w-full rounded-xl border border-[#DCE6F5] bg-[#F8FAFE] px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#495A7A]">
              Mobile Number
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210"
              className="mt-1.5 w-full rounded-xl border border-[#DCE6F5] bg-[#F8FAFE] px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#495A7A]">
              College / University (Optional)
            </label>
            <input
              value={collegeName}
              onChange={(e) => setCollegeName(e.target.value)}
              placeholder="Your college or institute"
              className="mt-1.5 w-full rounded-xl border border-[#DCE6F5] bg-[#F8FAFE] px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#495A7A]">
              Degree
            </label>
            <input
              value={degree}
              onChange={(e) => setDegree(e.target.value)}
              placeholder="B.Tech / B.Sc / MCA"
              className="mt-1.5 w-full rounded-xl border border-[#DCE6F5] bg-[#F8FAFE] px-3.5 py-2.5 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#495A7A]">
                Branch
              </label>
              <input
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="CSE / ECE"
                className="mt-1.5 w-full rounded-xl border border-[#DCE6F5] bg-[#F8FAFE] px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#495A7A]">
                Grad Year
              </label>
              <input
                type="number"
                value={gradYear}
                onChange={(e) => setGradYear(e.target.value)}
                placeholder="2026"
                className="mt-1.5 w-full rounded-xl border border-[#DCE6F5] bg-[#F8FAFE] px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-[#495A7A]">
              Skills (comma-separated)
            </label>
            <input
              value={skillsCsv}
              onChange={(e) => setSkillsCsv(e.target.value)}
              placeholder="Python, FastAPI, React, SQL, Machine Learning"
              className="mt-1.5 w-full rounded-xl border border-[#DCE6F5] bg-[#F8FAFE] px-3.5 py-2.5 text-sm"
            />
          </div>
          <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 border-t border-[#EEF3FB] pt-4">
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#5A6B8C]">
              <span className="inline-flex items-center gap-1.5">
                <UserCheck className="h-4 w-4 text-[#079BEA]" />
                Email: {user.email_verified ? "Verified" : "Unverified"}
              </span>
              <span>·</span>
              <span>
                Academic / ID Verification (Optional):{" "}
                <strong className="text-[#061A48]">
                  {profile?.profile_verification?.student_verified
                    ? "Verified"
                    : profile?.profile_verification?.status || "Not submitted"}
                </strong>
              </span>
              {!profile?.profile_verification?.student_verified && (
                <label className="cursor-pointer rounded-lg border border-[#DCE6F5] bg-[#F8FAFE] px-2.5 py-1 font-bold text-[#075BCC] hover:bg-[#EFF7FF]">
                  {verifyingId ? "Uploading ID..." : "Upload ID (Optional, PDF/Image)"}
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void submitStudentVerification(f);
                    }}
                  />
                </label>
              )}
            </div>
            <button
              type="submit"
              disabled={savingProfile}
              className="mastry-ribbon-gradient rounded-xl px-5 py-2.5 text-xs font-bold text-white"
            >
              {savingProfile ? "Saving..." : "Save Profile"}
            </button>
          </div>
        </form>
      ) : tab === "applications" ? (
        <div className="mt-6 space-y-6">
          {/* Job Applications */}
          <div className="space-y-3">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#495A7A]">
              Job Applications ({applications.length})
            </h2>
            {applications.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-[#C7D7EE] bg-white p-8 text-center text-sm text-[#5A6B8C]">
                No job applications submitted yet.{" "}
                <Link href="/jobs" className="font-bold text-[#075BCC] underline">
                  Browse verified jobs →
                </Link>
              </div>
            ) : (
              applications.map((a) => (
                <div
                  key={a.id}
                  className="rounded-2xl border border-[#DCE6F5] bg-white p-5 space-y-3"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-base font-extrabold text-[#061A48]">{a.job_title}</p>
                      <p className="text-xs text-[#5A6B8C]">
                        {a.company_name}
                        {a.resume_title ? ` · Resume: ${a.resume_title}` : ""}
                        {typeof a.ats_score === "number" ? ` · ATS ${a.ats_score}/100` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="rounded-lg bg-[#EFF7FF] px-3 py-1 font-mono text-xs font-bold uppercase text-[#075BCC]">
                        {a.status.replace("_", " ")}
                      </span>
                      {!["withdrawn", "rejected", "selected"].includes(a.status) && (
                        <button
                          type="button"
                          onClick={() => void withdrawApp(a.id)}
                          className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 hover:text-red-600"
                        >
                          Withdraw
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Scheduled Interviews */}
                  {a.interviews && a.interviews.length > 0 && (
                    <div className="rounded-xl border border-[#079BEA]/30 bg-[#EFF7FF] p-3 text-xs space-y-1">
                      <p className="font-bold text-[#061A48]">Scheduled Interview</p>
                      {a.interviews.map((iv) => (
                        <div key={iv.id} className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            <strong>{iv.title}</strong> — {new Date(iv.scheduled_at).toLocaleString()}
                          </span>
                          {iv.meeting_link && (
                            <a
                              href={iv.meeting_link}
                              target="_blank"
                              rel="noreferrer"
                              className="font-bold text-[#075BCC] underline"
                            >
                              Join Meeting →
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Recruiter Replies & Timeline */}
                  {a.events && a.events.length > 0 && (
                    <div className="rounded-xl bg-[#F8FAFE] p-3 space-y-1.5 text-xs">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B8C]">
                        Updates &amp; Recruiter Replies
                      </p>
                      {a.events.map((ev) => (
                        <div key={ev.id} className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-[#111F3F]">
                            <strong className="uppercase text-[#075BCC]">
                              {(ev.new_status || ev.event_type).replace("_", " ")}:
                            </strong>{" "}
                            {ev.note || "Updated"}
                          </span>
                          <span className="text-[10px] text-[#5A6B8C]">
                            {new Date(ev.created_at).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Hackathons, Scholarships, Fellowships & Internships Applications */}
          <div className="space-y-3">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#495A7A]">
              Hackathons, Scholarships, Fellowships &amp; Internships ({oppApplications.length})
            </h2>
            {oppApplications.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-[#C7D7EE] bg-white p-8 text-center text-sm text-[#5A6B8C]">
                No program applications submitted yet.{" "}
                <Link href="/opportunities" className="font-bold text-[#075BCC] underline">
                  Explore opportunities →
                </Link>
              </div>
            ) : (
              oppApplications.map((oa) => (
                <div
                  key={oa.id}
                  className="rounded-2xl border border-[#DCE6F5] bg-white p-5 space-y-2.5"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-[#EEF4FF] px-2 py-0.5 text-[10px] font-bold uppercase text-[#275DF5]">
                          {oa.category}
                        </span>
                        <p className="text-base font-extrabold text-[#061A48]">{oa.title}</p>
                      </div>
                      <p className="mt-1 text-xs text-[#5A6B8C]">
                        {oa.organizer}
                        {oa.mode ? ` · ${oa.mode}` : ""}
                        {oa.created_at ? ` · Applied ${new Date(oa.created_at).toLocaleDateString()}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span
                        className={`inline-flex w-fit rounded-lg px-3 py-1 font-mono text-xs font-bold uppercase ${
                          oa.status === "shortlisted" || oa.status === "selected"
                            ? "bg-emerald-50 text-emerald-700"
                            : oa.status === "rejected"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-[#EFF7FF] text-[#075BCC]"
                        }`}
                      >
                        {oa.status.replace("_", " ")}
                      </span>
                      {!["withdrawn", "rejected", "selected"].includes(oa.status) && (
                        <button
                          type="button"
                          onClick={() => void withdrawOppApp(oa.id)}
                          className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 hover:text-red-600"
                        >
                          Withdraw
                        </button>
                      )}
                    </div>
                  </div>
                  {oa.recruiter_note && (
                    <div className="rounded-xl border border-[#DCE6F5] bg-[#F8FAFE] px-3.5 py-2.5 text-xs text-[#111F3F]">
                      <span className="font-bold uppercase tracking-wider text-[10px] text-[#075BCC]">
                        Organizer Note:{" "}
                      </span>
                      {oa.recruiter_note}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {savedJobs.length === 0 ? (
            <div className="col-span-full rounded-3xl border border-dashed border-[#C7D7EE] bg-white p-8 text-center text-sm text-[#5A6B8C]">
              No saved jobs yet.
            </div>
          ) : (
            savedJobs.map((j) => (
              <Link
                key={j.id}
                href={`/jobs/${j.slug || j.id}`}
                className="rounded-2xl border border-[#DCE6F5] bg-white p-4 hover:border-[#075BCC]"
              >
                <p className="text-xs font-semibold text-[#5A6B8C]">{j.company_name}</p>
                <p className="mt-1 text-base font-bold text-[#061A48]">{j.title}</p>
              </Link>
            ))
          )}
        </div>
      )}
    </div>
  );
}
