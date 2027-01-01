"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Award,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Mail,
  MapPin,
  Phone,
  PlusCircle,
  Send,
  Trash2,
  Trophy,
  Users,
} from "lucide-react";
import { API_V1, apiFetch, getStoredToken } from "@/lib/api";
import { useRealtimeTopics } from "@/lib/realtime";

export interface RecruiterOpportunityRow {
  id: string;
  title: string;
  slug: string;
  category: "internship" | "hackathon" | "fellowship" | "scholarship";
  organizer: string;
  mode: "online" | "offline" | "hybrid";
  location?: string | null;
  deadline_at?: string | null;
  description: string;
  apply_url?: string | null;
  published: boolean;
  applicants_count?: number;
  created_at?: string | null;
}

interface OpportunityApplicantRow {
  id: string;
  opportunity_id: string;
  opportunity_title: string;
  opportunity_category: string;
  user_id: string;
  full_name: string;
  email: string;
  phone?: string | null;
  college_or_company?: string | null;
  portfolio_url?: string | null;
  motivation?: string | null;
  resume_id?: string | null;
  resume_file_name?: string | null;
  status: string;
  recruiter_note?: string | null;
  created_at?: string | null;
}

const APP_STAGES = [
  { value: "under_review", label: "Under Review" },
  { value: "shortlisted", label: "Shortlisted" },
  { value: "selected", label: "Selected" },
  { value: "rejected", label: "Rejected" },
];

const CATEGORIES = [
  { value: "hackathon", label: "Hackathon", icon: Trophy, route: "/opportunities/hackathons", tone: "bg-[#FFF0F3] text-[#D6336C]" },
  { value: "scholarship", label: "Scholarship", icon: Award, route: "/opportunities/scholarships", tone: "bg-[#FDF6E3] text-[#9A6F00]" },
  { value: "fellowship", label: "Fellowship", icon: Award, route: "/opportunities/fellowships", tone: "bg-[#EEF4FF] text-[#275DF5]" },
] as const;

export function RecruiterOpportunitiesPanel({
  organizationId,
  organizationName,
  onNotice,
  onError,
}: {
  organizationId?: string;
  organizationName?: string;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const searchParams = useSearchParams();
  const preset = searchParams.get("category");
  const initialCat =
    preset && ["hackathon", "scholarship", "fellowship"].includes(preset)
      ? (preset as RecruiterOpportunityRow["category"])
      : "hackathon";

  const [items, setItems] = useState<RecruiterOpportunityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Applicant review panel state
  const [expandedOppId, setExpandedOppId] = useState<string | null>(null);
  const [applicantsByOpp, setApplicantsByOpp] = useState<Record<string, OpportunityApplicantRow[]>>({});
  const [loadingApplicantsFor, setLoadingApplicantsFor] = useState<string | null>(null);
  const [stageDraft, setStageDraft] = useState<Record<string, string>>({});
  const [noteDraft, setNoteDraft] = useState<Record<string, string>>({});
  const [savingAppId, setSavingAppId] = useState<string | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<RecruiterOpportunityRow["category"] | null>(null);
  const category = selectedCategory ?? initialCat;
  const [title, setTitle] = useState("");
  const [organizer, setOrganizer] = useState("");
  const effectiveOrganizer = organizer || organizationName || "";
  const [mode, setMode] = useState<"online" | "offline" | "hybrid">("online");
  const [location, setLocation] = useState("");
  const [deadline, setDeadline] = useState("");
  const [applyUrl, setApplyUrl] = useState("");
  const [description, setDescription] = useState("");
  const [published, setPublished] = useState(true);

  const loadOpportunities = useCallback(async () => {
    setLoading(true);
    try {
      const list = await apiFetch<RecruiterOpportunityRow[]>("/recruiter/opportunities");
      setItems(list || []);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not load published programs.");
    } finally {
      setLoading(false);
    }
  }, [onError]);

  const loadApplicantsFor = useCallback(
    async (oppId: string) => {
      setLoadingApplicantsFor(oppId);
      try {
        const rows = await apiFetch<OpportunityApplicantRow[]>(
          `/recruiter/opportunities/${oppId}/applicants`
        );
        setApplicantsByOpp((prev) => ({ ...prev, [oppId]: rows || [] }));
        setStageDraft((prev) => {
          const next = { ...prev };
          for (const r of rows || []) {
            if (!next[r.id]) {
              next[r.id] = r.status === "submitted" ? "shortlisted" : r.status;
            }
          }
          return next;
        });
        setNoteDraft((prev) => {
          const next = { ...prev };
          for (const r of rows || []) {
            if (next[r.id] === undefined) {
              next[r.id] = r.recruiter_note || "";
            }
          }
          return next;
        });
      } catch (err) {
        onError(err instanceof Error ? err.message : "Could not load applicants for this program.");
      } finally {
        setLoadingApplicantsFor(null);
      }
    },
    [onError]
  );

  const onErrorRef = React.useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const list = await apiFetch<RecruiterOpportunityRow[]>("/recruiter/opportunities");
        if (active) setItems(list || []);
      } catch (err) {
        if (active)
          onErrorRef.current(
            err instanceof Error ? err.message : "Could not load published programs."
          );
      } finally {
        if (active) setLoading(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  useRealtimeTopics(organizationId ? [`org:${organizationId}`] : [], (msg) => {
    if (msg.event === "opportunity.applicant_received") {
      const oppId = String(msg.payload?.opportunity_id || "");
      const cand = String(msg.payload?.candidate_name || "A candidate");
      const titleLabel = String(msg.payload?.opportunity_title || "your program");
      onNotice(`${cand} just applied to "${titleLabel}"!`);
      void loadOpportunities();
      if (oppId && expandedOppId === oppId) {
        void loadApplicantsFor(oppId);
      }
    }
  });

  async function toggleApplicants(oppId: string) {
    if (expandedOppId === oppId) {
      setExpandedOppId(null);
      return;
    }
    setExpandedOppId(oppId);
    await loadApplicantsFor(oppId);
  }

  async function updateApplicantStage(oppId: string, app: OpportunityApplicantRow) {
    setSavingAppId(app.id);
    try {
      const status = stageDraft[app.id] || "under_review";
      const note = (noteDraft[app.id] || "").trim();
      await apiFetch(`/recruiter/opportunity-applications/${app.id}/stage`, {
        method: "PATCH",
        body: JSON.stringify({ status, note: note || null }),
      });
      onNotice(`Updated ${app.full_name} to ${status.replace("_", " ")} and notified candidate.`);
      await loadApplicantsFor(oppId);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update applicant stage.");
    } finally {
      setSavingAppId(null);
    }
  }

  async function downloadResume(appId: string, fileName: string) {
    try {
      const token = getStoredToken();
      const res = await fetch(`${API_V1}/recruiter/opportunity-applications/${appId}/resume/download`, {
        credentials: "include",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`Could not fetch resume (${res.status})`);
      const cd = res.headers.get("Content-Disposition") || "";
      const match = cd.match(/filename="?([^"]+)"?/i);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = match?.[1] || fileName;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not download resume.");
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    onError("");
    onNotice("");
    try {
      const isoDeadline = deadline ? new Date(`${deadline}T23:59:00Z`).toISOString() : null;
      await apiFetch<RecruiterOpportunityRow>("/recruiter/opportunities", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          category,
          organizer: effectiveOrganizer.trim() || "Organization",
          mode,
          location: location.trim() || null,
          deadline_at: isoDeadline,
          apply_url: applyUrl.trim() || null,
          description: description.trim(),
          published,
        }),
      });
      setTitle("");
      setLocation("");
      setDeadline("");
      setApplyUrl("");
      setDescription("");
      onNotice(
        published
          ? `${category.charAt(0).toUpperCase() + category.slice(1)} published live on the Opportunities portal.`
          : "Program saved as draft."
      );
      await loadOpportunities();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not publish program.");
    } finally {
      setSubmitting(false);
    }
  }

  async function togglePublish(row: RecruiterOpportunityRow) {
    onError("");
    try {
      await apiFetch(`/recruiter/opportunities/${row.id}`, {
        method: "PATCH",
        body: JSON.stringify({ published: !row.published }),
      });
      onNotice(row.published ? "Program moved to draft." : "Program published live.");
      await loadOpportunities();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update status.");
    }
  }

  async function handleDelete(row: RecruiterOpportunityRow) {
    onError("");
    try {
      await apiFetch(`/recruiter/opportunities/${row.id}`, { method: "DELETE" });
      if (expandedOppId === row.id) setExpandedOppId(null);
      onNotice("Program removed.");
      await loadOpportunities();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not delete program.");
    }
  }

  const publicRoute = (cat: string) =>
    CATEGORIES.find((c) => c.value === cat)?.route || "/opportunities";

  return (
    <div className="max-w-5xl space-y-8">
      {/* Publish Form — Open-canvas InsiderJobs style */}
      <form onSubmit={handleCreate} className="max-w-3xl space-y-5">
        <div className="border-b border-[#E5E7EB] pb-4">
          <h1 className="text-lg font-bold text-[#18191C]">
            Hackathons &amp; Events
          </h1>
          <p className="mt-1 text-xs text-[#5E6670]">
            Publish hackathons, scholarships, or fellowships with in-platform applications routed straight to you. To post an internship, use{" "}
            <Link href="/recruiter/post-job" className="font-semibold text-[#0A65CC] hover:underline">
              Add Job
            </Link>{" "}
            and select <strong>Internship</strong> as the employment type.
          </p>
        </div>

        {/* Category Tabs */}
        <div>
          <label className="mb-2 block text-[13px] font-medium text-[#18191C]">
            Program Category
          </label>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map((c) => {
              const Icon = c.icon;
              const active = category === c.value;
              return (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => setSelectedCategory(c.value)}
                  className={`inline-flex items-center gap-1.5 rounded-[4px] border px-3.5 py-2 text-xs font-semibold transition ${
                    active
                      ? "border-[#0A65CC] bg-[#E7F0FA] text-[#0A65CC]"
                      : "border-[#D1D5DB] bg-white text-[#474D6A] hover:border-[#0A65CC] hover:text-[#18191C]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-[13px] font-medium text-[#18191C]">
              Program Title
            </label>
            <input
              required
              minLength={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. National AI Innovation Hackathon 2026"
              className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-[13px] text-[#18191C] outline-none placeholder:text-[#9CA3AF] focus:border-[#0A65CC]"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[13px] font-medium text-[#18191C]">
              Organizer / Institution Name
            </label>
            <input
              required
              value={effectiveOrganizer}
              onChange={(e) => setOrganizer(e.target.value)}
              placeholder="Organizer name"
              className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-[13px] text-[#18191C] outline-none placeholder:text-[#9CA3AF] focus:border-[#0A65CC]"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-[13px] font-medium text-[#18191C]">
              Mode
            </label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as "online" | "offline" | "hybrid")}
              className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-2.5 text-[13px] text-[#18191C] outline-none focus:border-[#0A65CC]"
            >
              <option value="online">Online</option>
              <option value="hybrid">Hybrid</option>
              <option value="offline">Offline / In-Person</option>
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-[13px] font-medium text-[#18191C]">
              Location
            </label>
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g. Pan-India / Remote"
              className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-[13px] text-[#18191C] outline-none placeholder:text-[#9CA3AF] focus:border-[#0A65CC]"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[13px] font-medium text-[#18191C]">
              Application Deadline
            </label>
            <input
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              aria-label="Application Deadline"
              className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-[13px] text-[#18191C] outline-none focus:border-[#0A65CC]"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-[13px] font-medium text-[#18191C]">
            External Info / Registration URL <span className="font-normal text-[#767F8C]">(Optional)</span>
          </label>
          <input
            type="url"
            value={applyUrl}
            onChange={(e) => setApplyUrl(e.target.value)}
            placeholder="https://..."
            className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-[13px] text-[#18191C] outline-none placeholder:text-[#9CA3AF] focus:border-[#0A65CC]"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-[13px] font-medium text-[#18191C]">
            Program Description
          </label>
          <textarea
            required
            minLength={15}
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Eligibility, tracks, timeline, awards/stipend, and application instructions (minimum 15 characters)"
            className="w-full rounded-[4px] border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-[13px] text-[#18191C] outline-none placeholder:text-[#9CA3AF] focus:border-[#0A65CC]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-[#474D6A]">
            <input
              type="checkbox"
              checked={published}
              onChange={(e) => setPublished(e.target.checked)}
              className="h-4 w-4 accent-[#0A65CC]"
            />
            Publish immediately to the public Opportunities portal
          </label>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#18191C] px-7 py-2.5 text-xs font-semibold uppercase tracking-wide text-white transition hover:bg-[#0A65CC] disabled:opacity-60"
          >
            <PlusCircle className="h-3.5 w-3.5" />
            {submitting ? "Publishing…" : published ? "Publish Program" : "Save Draft"}
          </button>
        </div>
      </form>

      {/* Organization Published Programs Table — matches Manage Jobs */}
      <div className="space-y-3 border-t border-[#E5E7EB] pt-6">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-[#18191C]">
            Your Published Programs ({items.length})
          </h2>
          <Link
            href="/opportunities"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#0A65CC] hover:underline"
          >
            View Portal <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        </div>

        {loading ? (
          <div className="h-28 animate-pulse rounded-[6px] border border-[#E5E7EB] bg-[#F8FAFC]" />
        ) : (
          <div className="overflow-x-auto rounded-[6px] border border-[#E5E7EB] bg-white">
            <table className="w-full min-w-[720px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-[#E5E7EB] text-xs font-semibold text-[#18191C]">
                  <th className="w-12 px-5 py-3.5">#</th>
                  <th className="px-4 py-3.5">Program Title</th>
                  <th className="px-4 py-3.5">Category</th>
                  <th className="px-4 py-3.5">Location</th>
                  <th className="px-4 py-3.5 text-center">Applicants</th>
                  <th className="px-4 py-3.5 text-center">Visible</th>
                  <th className="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-xs text-[#767F8C]">
                      No hackathons, scholarships, fellowships, or internships published yet.
                    </td>
                  </tr>
                ) : (
                  items.map((row, idx) => {
                    const isExpanded = expandedOppId === row.id;
                    const oppApps = applicantsByOpp[row.id] || [];
                    const appCount = row.applicants_count ?? oppApps.length;

                    return (
                      <React.Fragment key={row.id}>
                        <tr className="text-[#474D6A] transition hover:bg-[#F8FAFC]">
                          <td className="px-5 py-4 text-[#767F8C]">{idx + 1}</td>
                          <td className="px-4 py-4">
                            <p className="font-medium text-[#18191C]">{row.title}</p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-3 text-[11px] text-[#767F8C]">
                              <span>{row.organizer}</span>
                              {row.deadline_at && (
                                <span className="inline-flex items-center gap-1">
                                  <Calendar className="h-3 w-3" /> Due{" "}
                                  {new Date(row.deadline_at).toLocaleDateString()}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <span className="inline-flex rounded-[4px] bg-[#E7F0FA] px-2.5 py-0.5 text-[11px] font-semibold capitalize text-[#0A65CC]">
                              {row.category}
                            </span>
                          </td>
                          <td className="px-4 py-4">
                            <span className="inline-flex items-center gap-1 capitalize">
                              <MapPin className="h-3.5 w-3.5 text-[#767F8C]" />
                              {row.location || row.mode}
                            </span>
                          </td>
                          <td className="px-4 py-4 text-center">
                            <button
                              type="button"
                              onClick={() => void toggleApplicants(row.id)}
                              className={`inline-flex items-center gap-1 rounded-[4px] px-2.5 py-1 text-xs font-semibold transition ${
                                isExpanded
                                  ? "bg-[#0A65CC] text-white"
                                  : "bg-[#E7F0FA] text-[#0A65CC] hover:bg-[#D5E6FA]"
                              }`}
                            >
                              <Users className="h-3.5 w-3.5" />
                              {String(appCount).padStart(2, "0")}
                              {isExpanded ? (
                                <ChevronUp className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </td>
                          <td className="px-4 py-4 text-center">
                            <input
                              type="checkbox"
                              checked={row.published}
                              onChange={() => void togglePublish(row)}
                              aria-label={`${row.title} visible`}
                              className="h-4 w-4 cursor-pointer accent-[#0A65CC]"
                            />
                          </td>
                          <td className="px-5 py-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {row.published && (
                                <Link
                                  href={publicRoute(row.category)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 rounded-[4px] bg-[#E7F0FA] px-2.5 py-1 text-[11px] font-semibold text-[#0A65CC] hover:bg-[#D5E6FA]"
                                >
                                  View <ExternalLink className="h-3 w-3" />
                                </Link>
                              )}
                              <button
                                type="button"
                                onClick={() => void togglePublish(row)}
                                className="inline-flex items-center gap-1 rounded-[4px] border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#474D6A] hover:border-[#0A65CC] hover:text-[#18191C]"
                              >
                                <CheckCircle2 className="h-3 w-3 text-[#0A65CC]" />
                                {row.published ? "Hide" : "Publish"}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDelete(row)}
                                aria-label="Delete program"
                                className="rounded-[4px] p-1.5 text-[#767F8C] hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>

                        {/* Expandable Applicants Review Row */}
                        {isExpanded && (
                          <tr>
                            <td colSpan={7} className="bg-[#F8FAFC] px-5 py-4">
                              <div className="space-y-3">
                                <div className="flex items-center justify-between">
                                  <p className="text-xs font-bold uppercase tracking-wider text-[#18191C]">
                                    Candidate Applications — {row.title}
                                  </p>
                                  <span className="text-[11px] font-medium text-[#767F8C]">
                                    {oppApps.length} total
                                  </span>
                                </div>

                                {loadingApplicantsFor === row.id ? (
                                  <div className="h-20 animate-pulse rounded-[6px] border border-[#E5E7EB] bg-white" />
                                ) : oppApps.length === 0 ? (
                                  <p className="rounded-[6px] border border-dashed border-[#D1D5DB] bg-white p-6 text-center text-xs text-[#767F8C]">
                                    No candidates have applied to this {row.category} yet.
                                  </p>
                                ) : (
                                  <div className="space-y-3">
                                    {oppApps.map((app) => (
                                      <div
                                        key={app.id}
                                        className="space-y-3 rounded-[6px] border border-[#E5E7EB] bg-white p-4"
                                      >
                                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                                          <div className="space-y-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                              <p className="text-sm font-semibold text-[#18191C]">
                                                {app.full_name}
                                              </p>
                                              <span
                                                className={`rounded-[4px] px-2 py-0.5 text-[10px] font-bold uppercase ${
                                                  app.status === "shortlisted" || app.status === "selected"
                                                    ? "bg-emerald-50 text-emerald-700"
                                                    : app.status === "rejected"
                                                      ? "bg-rose-50 text-rose-700"
                                                      : "bg-[#E7F0FA] text-[#0A65CC]"
                                                }`}
                                              >
                                                {app.status.replace("_", " ")}
                                              </span>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-3 text-xs text-[#5E6670]">
                                              <span className="inline-flex items-center gap-1">
                                                <Mail className="h-3.5 w-3.5 text-[#0A65CC]" /> {app.email}
                                              </span>
                                              {app.phone && (
                                                <span className="inline-flex items-center gap-1">
                                                  <Phone className="h-3.5 w-3.5 text-[#0A65CC]" /> {app.phone}
                                                </span>
                                              )}
                                              {app.college_or_company && (
                                                <span className="font-medium text-[#18191C]">
                                                  {app.college_or_company}
                                                </span>
                                              )}
                                            </div>
                                          </div>

                                          <div className="flex flex-wrap items-center gap-2">
                                            {app.portfolio_url && (
                                              <a
                                                href={app.portfolio_url}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="inline-flex items-center gap-1 rounded-[4px] border border-[#E5E7EB] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#0A65CC] hover:border-[#0A65CC]"
                                              >
                                                Portfolio <ExternalLink className="h-3 w-3" />
                                              </a>
                                            )}
                                            {app.resume_id && app.resume_file_name && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  void downloadResume(app.id, app.resume_file_name || "resume.pdf")
                                                }
                                                className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#E7F0FA] px-3 py-1.5 text-[11px] font-semibold text-[#0A65CC] hover:bg-[#D5E6FA]"
                                              >
                                                Resume <Download className="h-3 w-3" />
                                              </button>
                                            )}
                                          </div>
                                        </div>

                                        {app.motivation && (
                                          <div className="rounded-[4px] border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2 text-xs leading-relaxed text-[#474D6A]">
                                            <span className="font-semibold text-[#18191C]">Pitch / Interest: </span>
                                            {app.motivation}
                                          </div>
                                        )}

                                        <div className="grid gap-2 border-t border-[#E5E7EB] pt-3 sm:grid-cols-12">
                                          <select
                                            value={stageDraft[app.id] || app.status}
                                            onChange={(e) =>
                                              setStageDraft((prev) => ({
                                                ...prev,
                                                [app.id]: e.target.value,
                                              }))
                                            }
                                            className="sm:col-span-3 rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-2 text-xs font-medium text-[#18191C] outline-none focus:border-[#0A65CC]"
                                          >
                                            {APP_STAGES.map((st) => (
                                              <option key={st.value} value={st.value}>
                                                {st.label}
                                              </option>
                                            ))}
                                          </select>
                                          <input
                                            type="text"
                                            value={noteDraft[app.id] ?? ""}
                                            onChange={(e) =>
                                              setNoteDraft((prev) => ({
                                                ...prev,
                                                [app.id]: e.target.value,
                                              }))
                                            }
                                            placeholder="Optional reply note sent to candidate…"
                                            className="sm:col-span-6 rounded-[4px] border border-[#D1D5DB] bg-white px-3 py-2 text-xs text-[#18191C] outline-none placeholder:text-[#9CA3AF] focus:border-[#0A65CC]"
                                          />
                                          <button
                                            type="button"
                                            disabled={savingAppId === app.id}
                                            onClick={() => void updateApplicantStage(row.id, app)}
                                            className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 rounded-[4px] bg-[#0A65CC] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0852A6] disabled:opacity-60"
                                          >
                                            <Send className="h-3.5 w-3.5" />
                                            {savingAppId === app.id ? "Sending…" : "Update & Notify"}
                                          </button>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
