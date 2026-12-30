"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BadgeCheck,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Compass,
  MapPin,
  Search,
  X,
} from "lucide-react";
import { apiFetch, type JobItem } from "@/lib/api";
import { useAuth } from "@/components/AuthContext";
import { CompanyLogo } from "@/components/CompanyLogo";
import { useRealtimeTopics, useSupabaseTableChanges } from "@/lib/realtime";

const JOBS_PER_PAGE = 9;

const BADGE_PALETTES = [
  { bg: "#E7F0FA", color: "#0A65CC" },
  { bg: "#EEF2FF", color: "#4338CA" },
  { bg: "#ECFDF5", color: "#047857" },
  { bg: "#FFF7ED", color: "#C2410C" },
  { bg: "#FEF2F2", color: "#B91C1C" },
  { bg: "#F5F3FF", color: "#6D28D9" },
  { bg: "#ECFEFF", color: "#0E7490" },
  { bg: "#18191C", color: "#FFFFFF" },
];

const CATEGORY_META: Record<string, { label: string; keywords: string[] }> = {
  it: {
    label: "IT jobs",
    keywords: [
      "software", "full stack", "backend", "frontend", "cloud", "security",
      "qa", "automation", "mobile", "developer", "api", "sql", "web", "it",
    ],
  },
  sales: {
    label: "Sales jobs",
    keywords: ["sales", "business development", "revenue", "account executive", "bde"],
  },
  marketing: {
    label: "Marketing jobs",
    keywords: ["marketing", "seo", "content", "growth", "brand", "campaign", "social media", "editorial"],
  },
  "data-science": {
    label: "Data Science jobs",
    keywords: ["data", "ai", "machine learning", "analytics", "analyst", "statistical", "research", "ml", "sql"],
  },
  hr: {
    label: "HR jobs",
    keywords: ["hr", "human resources", "talent", "recruiter", "people", "hiring"],
  },
  engineering: {
    label: "Engineering jobs",
    keywords: ["engineer", "developer", "architect", "infrastructure", "qa", "automation", "mobile", "backend", "frontend", "full stack"],
  },
};

const DEMAND_LABELS: Record<string, string> = {
  fresher: "Fresher jobs",
  mnc: "MNC jobs",
  wfh: "Work from home jobs",
  "walk-in": "Walk-in jobs",
};

function formatLabel(value: string): string {
  return value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function cityMatches(jobLoc: string, filterLoc: string): boolean {
  const jl = jobLoc.toLowerCase();
  const fl = filterLoc.toLowerCase().trim();
  if (!fl) return true;
  if (fl === "bangalore" || fl === "bengaluru") {
    return jl.includes("bengaluru") || jl.includes("bangalore");
  }
  if (fl === "delhi" || fl === "delhi ncr") {
    return jl.includes("delhi") || jl.includes("ncr") || jl.includes("noida") || jl.includes("gurgaon") || jl.includes("gurugram");
  }
  return jl.includes(fl);
}

export interface JobsListPageProps {
  defaultMode?: string;
  defaultCity?: string;
  pageHeading?: string;
  pageSubtitle?: string;
}

function JobsPageInner({
  defaultMode = "",
  defaultCity = "",
  pageHeading = "Latest jobs",
  pageSubtitle = "Get your desired job from verified companies",
}: JobsListPageProps) {
  const { user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlQ = searchParams.get("q") || "";
  const urlCity = searchParams.get("city") || defaultCity;
  const urlMode = searchParams.get("work_mode") || defaultMode;
  const urlEmpType = searchParams.get("employment_type") || "";
  const urlTags = searchParams.get("tags") || "";
  const urlCategory = (searchParams.get("category") || "").toLowerCase();
  const urlDemand = (searchParams.get("demand") || "").toLowerCase();

  const parseCsv = (raw: string) =>
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

  const parseCatsFromUrl = (modeStr: string, empStr: string, tagsStr: string) => {
    const out: string[] = [];
    for (const m of parseCsv(modeStr)) out.push(formatLabel(m));
    for (const e of parseCsv(empStr)) out.push(formatLabel(e));
    for (const t of parseCsv(tagsStr)) {
      const lbl = formatLabel(t);
      if (!out.includes(lbl)) out.push(lbl);
    }
    return out;
  };

  const [liveJobs, setLiveJobs] = useState<JobItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savedNotice, setSavedNotice] = useState("");

  // Search bar input drafts
  const [searchInput, setSearchInput] = useState(urlQ);
  const [cityInput, setCityInput] = useState(urlCity);

  // Active facet filters
  const [activeQuery, setActiveQuery] = useState(urlQ);
  const [activeCategory, setActiveCategory] = useState(urlCategory);
  const [activeDemand, setActiveDemand] = useState(urlDemand);
  const [selectedCategories, setSelectedCategories] = useState<string[]>(() =>
    parseCatsFromUrl(urlMode, urlEmpType, urlTags)
  );
  const [selectedLocations, setSelectedLocations] = useState<string[]>(() =>
    parseCsv(urlCity)
  );
  const [page, setPage] = useState(1);

  // Sync filter state ONLY on external URL navigations (e.g., navbar Jobs dropdown clicks),
  // never wiping local multi-select checkboxes during our own URL updates.
  const paramsKey = searchParams.toString();
  const lastSyncedKeyRef = React.useRef(paramsKey);
  const internalNavRef = React.useRef<string | null>(null);
  useEffect(() => {
    if (internalNavRef.current !== null && paramsKey === internalNavRef.current) {
      internalNavRef.current = null;
      lastSyncedKeyRef.current = paramsKey;
      return;
    }
    if (paramsKey === lastSyncedKeyRef.current) return;
    lastSyncedKeyRef.current = paramsKey;
    const nextQ = searchParams.get("q") || "";
    const nextCity = searchParams.get("city") || defaultCity;
    const nextMode = searchParams.get("work_mode") || defaultMode;
    const nextEmp = searchParams.get("employment_type") || "";
    const nextTags = searchParams.get("tags") || "";
    const nextCat = (searchParams.get("category") || "").toLowerCase();
    const nextDemand = (searchParams.get("demand") || "").toLowerCase();
    setSearchInput(nextQ);
    setActiveQuery(nextQ);
    setCityInput(nextCity);
    setActiveCategory(nextCat);
    setActiveDemand(nextDemand);
    setSelectedCategories(parseCatsFromUrl(nextMode, nextEmp, nextTags));
    setSelectedLocations(parseCsv(nextCity));
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramsKey, defaultCity, defaultMode]);

  const loadJobs = useCallback(async () => {
    setError("");
    try {
      const data = await apiFetch<{ items: JobItem[] }>("/jobs?limit=100", {
        skipAuth: true,
      });
      setLiveJobs(data.items || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load jobs.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const data = await apiFetch<{ items: JobItem[] }>("/jobs?limit=100", {
          skipAuth: true,
        });
        if (active) setLiveJobs(data.items || []);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Could not load jobs.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  useRealtimeTopics(["public:marketplace"], (msg) => {
    if (msg.event === "job.published") {
      void loadJobs();
    }
  });
  useSupabaseTableChanges(["jobs"], () => {
    void loadJobs();
  });

  // Sync ALL selected filters to the URL (comma-separated) without dropping multi-select options
  const syncUrl = useCallback(
    (
      qVal: string,
      cats: string[],
      locs: string[],
      catKey: string,
      demandKey: string
    ) => {
      const params = new URLSearchParams();
      if (qVal.trim()) params.set("q", qVal.trim());
      if (catKey) params.set("category", catKey);
      if (demandKey) params.set("demand", demandKey);
      if (locs.length > 0) params.set("city", locs.join(","));

      const knownModes = new Set(["Remote", "Hybrid", "Onsite"]);
      const knownEmps = new Set(["Full Time", "Part Time", "Internship", "Contract"]);
      const modeMatches = cats.filter((c) => knownModes.has(c)).map((c) => c.toLowerCase());
      const empMatches = cats
        .filter((c) => knownEmps.has(c))
        .map((c) => c.toLowerCase().replace(/\s+/g, "_"));
      const extraTags = cats
        .filter((c) => !knownModes.has(c) && !knownEmps.has(c))
        .map((c) => c.toLowerCase().replace(/\s+/g, "_"));

      if (modeMatches.length > 0) params.set("work_mode", modeMatches.join(","));
      if (empMatches.length > 0) params.set("employment_type", empMatches.join(","));
      if (extraTags.length > 0) params.set("tags", extraTags.join(","));

      const nextKey = params.toString();
      internalNavRef.current = nextKey;
      lastSyncedKeyRef.current = nextKey;
      router.replace(nextKey ? `/jobs?${nextKey}` : "/jobs", { scroll: false });
    },
    [router]
  );

  // Decorate live verified jobs from Supabase with badge color palettes
  const allJobs = useMemo(() => {
    return liveJobs.map((j, i) => {
      const pal = BADGE_PALETTES[i % BADGE_PALETTES.length];
      return { ...j, badgeBg: pal.bg, badgeColor: pal.color };
    });
  }, [liveJobs]);

  // Derive category & location facet counts dynamically from displayed jobs
  const categoryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const j of allJobs) {
      const typeKey = formatLabel(j.employment_type || "full_time");
      counts.set(typeKey, (counts.get(typeKey) || 0) + 1);
      if (j.work_mode) {
        const modeKey = formatLabel(j.work_mode);
        counts.set(modeKey, (counts.get(modeKey) || 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [allJobs]);

  const locationOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const j of allJobs) {
      const loc = (j.city || j.country || "").trim();
      if (!loc) continue;
      counts.set(loc, (counts.get(loc) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [allJobs]);

  const filteredJobs = useMemo(() => {
    const q = activeQuery.trim().toLowerCase();
    const catMeta = activeCategory ? CATEGORY_META[activeCategory] : null;
    return allJobs.filter((j) => {
      const hay = `${j.title} ${j.company_name} ${j.description} ${j.responsibilities || ""} ${(j.required_skills || []).join(" ")} ${(j.preferred_skills || []).join(" ")}`.toLowerCase();
      if (q && !hay.includes(q)) return false;

      if (catMeta && !catMeta.keywords.some((kw) => hay.includes(kw))) {
        return false;
      }

      if (activeDemand === "fresher") {
        const exp = typeof j.experience_min_months === "number" ? j.experience_min_months : 0;
        const isFresher =
          exp <= 6 ||
          j.employment_type === "internship" ||
          hay.includes("fresher") ||
          hay.includes("entry") ||
          hay.includes("intern");
        if (!isFresher) return false;
      } else if (activeDemand === "mnc") {
        const mncHint =
          /(global|enterprise|systems|corp|labs|technologies|solutions|digital|international|ventures|analytics)/i.test(
            `${j.company_name} ${j.description}`
          );
        if (!(j.company_verified && mncHint)) return false;
      } else if (activeDemand === "wfh") {
        if (j.work_mode !== "remote") return false;
      } else if (activeDemand === "walk-in") {
        if (j.work_mode !== "onsite" && !hay.includes("walk-in") && !hay.includes("walk in")) {
          return false;
        }
      }

      if (selectedCategories.length > 0) {
        const jobTags = new Set([
          formatLabel(j.employment_type || "full_time"),
          j.work_mode ? formatLabel(j.work_mode) : "",
        ]);
        if (!selectedCategories.some((c) => jobTags.has(c))) return false;
      }
      if (selectedLocations.length > 0) {
        const loc = (j.city || j.country || "").trim();
        if (!selectedLocations.some((l) => cityMatches(loc, l))) return false;
      }
      return true;
    });
  }, [allJobs, activeQuery, activeCategory, activeDemand, selectedCategories, selectedLocations]);

  const totalPages = Math.max(1, Math.ceil(filteredJobs.length / JOBS_PER_PAGE));
  const currentPage = Math.min(page, totalPages);
  const pagedJobs = filteredJobs.slice(
    (currentPage - 1) * JOBS_PER_PAGE,
    currentPage * JOBS_PER_PAGE
  );

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const nextQ = searchInput.trim();
    const nextLocs = cityInput.trim() ? [cityInput.trim()] : [];
    setActiveQuery(nextQ);
    setSelectedLocations(nextLocs);
    setPage(1);
    syncUrl(nextQ, selectedCategories, nextLocs, activeCategory, activeDemand);
  }

  function toggleCategory(label: string) {
    const next = selectedCategories.includes(label)
      ? selectedCategories.filter((x) => x !== label)
      : [...selectedCategories, label];
    setSelectedCategories(next);
    setPage(1);
    syncUrl(activeQuery, next, selectedLocations, activeCategory, activeDemand);
  }

  function toggleLocation(loc: string) {
    const next = selectedLocations.some((l) => l.toLowerCase() === loc.toLowerCase())
      ? selectedLocations.filter((x) => x.toLowerCase() !== loc.toLowerCase())
      : [...selectedLocations, loc];
    setSelectedLocations(next);
    setCityInput(next.length === 1 ? next[0] : "");
    setPage(1);
    syncUrl(activeQuery, selectedCategories, next, activeCategory, activeDemand);
  }

  function clearAllFilters() {
    setSearchInput("");
    setCityInput("");
    setActiveQuery("");
    setActiveCategory("");
    setActiveDemand("");
    setSelectedCategories([]);
    setSelectedLocations([]);
    setPage(1);
    syncUrl("", [], [], "", "");
  }

  function changePage(nextPage: number) {
    setPage(nextPage);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleSave(jobId: string) {
    if (!user) {
      setSavedNotice("Please sign in to save positions to your account.");
      return;
    }
    try {
      const res = await apiFetch<{ saved: boolean; job_id: string }>(`/saved-jobs/${jobId}`, {
        method: "POST",
      });
      setSavedNotice(
        res.saved ? "Position saved to your Saved Jobs." : "Position removed from Saved Jobs."
      );
    } catch (err) {
      setSavedNotice(err instanceof Error ? err.message : "Unable to save position.");
    }
  }

  const hasFilters = Boolean(
    activeQuery ||
      activeCategory ||
      activeDemand ||
      selectedCategories.length > 0 ||
      selectedLocations.length > 0
  );

  const dynamicHeading = activeCategory
    ? CATEGORY_META[activeCategory]?.label || pageHeading
    : activeDemand
      ? DEMAND_LABELS[activeDemand] || pageHeading
      : selectedLocations.length === 1
        ? `Jobs in ${selectedLocations[0]}`
        : pageHeading;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      {/* Compact Horizontal Search Bar */}
      <form
        onSubmit={handleSearchSubmit}
        className="naukri-search-bar mb-9 flex flex-col gap-2 rounded-lg border border-[#E4E5E8] bg-white p-2 sm:flex-row sm:items-center sm:gap-0"
      >
        <div className="flex flex-[1.15] min-w-0 items-center gap-2.5 px-3 py-1.5">
          <Search className="h-4 w-4 shrink-0 text-[#0A65CC]" />
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search role, skill, or company"
            className="w-full bg-transparent text-sm text-[#18191C] placeholder:text-[#767F8C] outline-none"
          />
        </div>
        <div className="hidden h-7 w-px bg-[#E4E5E8] sm:mx-2 sm:block" />
        <div className="flex items-center gap-2 px-3 py-1.5 sm:flex-[0.85] sm:min-w-[260px]">
          <MapPin className="h-4 w-4 shrink-0 text-[#0A65CC]" />
          <input
            value={cityInput}
            onChange={(e) => setCityInput(e.target.value)}
            placeholder="Location (e.g. Bengaluru)"
            className="w-full bg-transparent text-sm text-[#18191C] placeholder:text-[#767F8C] outline-none"
          />
        </div>
        <button
          type="submit"
          className="shrink-0 rounded-[6px] bg-[#0A65CC] px-7 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0852A6]"
        >
          Search
        </button>
      </form>

      {/* Main 2-Column Layout */}
      <div className="grid gap-8 lg:grid-cols-12">
        {/* Left Filter Sidebar */}
        <aside className="space-y-7 lg:col-span-3">
          {/* Current Search */}
          <div>
            <h3 className="text-sm font-bold text-[#18191C]">Current Search</h3>
            {hasFilters ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {activeQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveQuery("");
                      setSearchInput("");
                      setPage(1);
                      syncUrl("", selectedCategories, selectedLocations, activeCategory, activeDemand);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#CFE0FF] bg-[#EEF4FF] px-3 py-1 text-xs font-medium text-[#0A65CC]"
                  >
                    {activeQuery} <X className="h-3 w-3" />
                  </button>
                )}
                {activeCategory && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCategory("");
                      setPage(1);
                      syncUrl(activeQuery, selectedCategories, selectedLocations, "", activeDemand);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#CFE0FF] bg-[#EEF4FF] px-3 py-1 text-xs font-medium text-[#0A65CC]"
                  >
                    {CATEGORY_META[activeCategory]?.label || activeCategory} <X className="h-3 w-3" />
                  </button>
                )}
                {activeDemand && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveDemand("");
                      setPage(1);
                      syncUrl(activeQuery, selectedCategories, selectedLocations, activeCategory, "");
                    }}
                    className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#CFE0FF] bg-[#EEF4FF] px-3 py-1 text-xs font-medium text-[#0A65CC]"
                  >
                    {DEMAND_LABELS[activeDemand] || activeDemand} <X className="h-3 w-3" />
                  </button>
                )}
                {selectedCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => toggleCategory(cat)}
                    className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#CFE0FF] bg-[#EEF4FF] px-3 py-1 text-xs font-medium text-[#0A65CC]"
                  >
                    {cat} <X className="h-3 w-3" />
                  </button>
                ))}
                {selectedLocations.map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => toggleLocation(loc)}
                    className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#FFD6D2] bg-[#FFF1F0] px-3 py-1 text-xs font-medium text-[#B45353]"
                  >
                    {loc} <X className="h-3 w-3" />
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-[#767F8C]">
                Showing all {filteredJobs.length} position{filteredJobs.length === 1 ? "" : "s"}
              </p>
            )}
            {hasFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="mt-2.5 text-xs font-semibold text-[#0A65CC] hover:underline"
              >
                Clear all
              </button>
            )}
          </div>

          {/* Search by Categories */}
          {categoryOptions.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-[#18191C]">Search by Categories</h3>
              <div className="mt-3 space-y-2.5">
                {categoryOptions.map(([label, count]) => {
                  const checked = selectedCategories.includes(label);
                  return (
                    <label
                      key={label}
                      className="flex cursor-pointer items-center gap-2.5 text-sm text-[#5E6670] hover:text-[#18191C]"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCategory(label)}
                        className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0A65CC]"
                      />
                      <span className={checked ? "font-semibold text-[#18191C]" : ""}>
                        {label} <span className="text-[#767F8C]">({count})</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Search by Location */}
          {locationOptions.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-[#18191C]">Search by Location</h3>
              <div className="mt-3 space-y-2.5">
                {locationOptions.map(([loc, count]) => {
                  const checked = selectedLocations.some((l) => cityMatches(loc, l));
                  return (
                    <label
                      key={loc}
                      className="flex cursor-pointer items-center gap-2.5 text-sm text-[#5E6670] hover:text-[#18191C]"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleLocation(loc)}
                        className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0A65CC]"
                      />
                      <span className={checked ? "font-semibold text-[#18191C]" : ""}>
                        {loc} <span className="text-[#767F8C]">({count})</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </aside>

        {/* Right 3x3 Jobs Grid */}
        <section className="lg:col-span-9">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-[#18191C] sm:text-[28px]">
                {dynamicHeading}
              </h1>
              <p className="mt-1 text-sm text-[#5E6670]">
                {loading ? "Loading verified positions…" : pageSubtitle}
              </p>
            </div>
            {!loading && (
              <p className="text-xs font-medium text-[#767F8C]">
                Page {currentPage} of {totalPages} · Showing {pagedJobs.length} of{" "}
                {filteredJobs.length}
              </p>
            )}
          </div>

          {savedNotice && (
            <div className="mb-4 rounded-[6px] border border-[#CFE0FF] bg-[#EEF4FF] px-4 py-2.5 text-xs font-semibold text-[#18191C]">
              {savedNotice}
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-[6px] border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              {error}
            </div>
          )}

          {loading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                <div
                  key={n}
                  className="h-56 animate-pulse rounded-lg border border-[#E4E5E8] bg-[#F5F6F8]"
                />
              ))}
            </div>
          ) : pagedJobs.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F5F6F8]/60 p-12 text-center">
              <Compass className="mx-auto h-9 w-9 text-[#0A65CC]" />
              <p className="mt-3 text-base font-bold text-[#18191C]">
                No verified jobs match your selected filters
              </p>
              <p className="mt-1 text-xs text-[#5E6670]">
                Try clearing a filter chip or browse all open positions.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-3">
                {hasFilters && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="rounded-[6px] border border-[#CEE0F5] bg-white px-5 py-2 text-xs font-semibold text-[#0A65CC] hover:bg-[#E7F0FA]"
                  >
                    Clear Filters
                  </button>
                )}
                <Link
                  href="/jobs"
                  className="rounded-[6px] bg-[#0A65CC] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0852A6]"
                >
                  View All Jobs
                </Link>
              </div>
            </div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {pagedJobs.map((job, idx) => {
                  const palette = BADGE_PALETTES[idx % BADGE_PALETTES.length];
                  const targetHref = `/jobs/${job.slug || job.id}`;
                  const applyHref = `${targetHref}#apply-section`;
                  return (
                    <article
                      key={job.id}
                      className="naukri-card flex flex-col justify-between rounded-lg p-5"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <CompanyLogo
                            name={job.company_name}
                            logoUrl={job.company_logo_url}
                            badgeBg={job.badgeBg || palette.bg}
                            badgeColor={job.badgeColor || palette.color}
                            size="md"
                          />
                          <div className="flex items-center gap-1.5">
                            {job.company_verified && (
                              <span
                                title="Verified employer"
                                className="inline-flex items-center text-[#0A65CC]"
                              >
                                <BadgeCheck className="h-4 w-4" />
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleSave(job.id)}
                              aria-label="Save position"
                              className="rounded-[4px] p-1 text-[#767F8C] transition hover:bg-[#E7F0FA] hover:text-[#0A65CC]"
                            >
                              <Bookmark className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <h2 className="mt-4 line-clamp-1 text-[15px] font-bold text-[#18191C]">
                          <Link href={targetHref} className="hover:text-[#0A65CC]">
                            {job.title}
                          </Link>
                        </h2>
                        <p className="mt-0.5 truncate text-xs font-medium text-[#767F8C]">
                          {job.company_name}
                        </p>

                        <div className="mt-2.5 flex flex-wrap gap-2">
                          <span className="rounded-[4px] border border-[#CFE0FF] bg-[#EEF4FF] px-2.5 py-0.5 text-[11px] font-medium text-[#0A65CC]">
                            {job.city || job.country}
                          </span>
                          <span className="rounded-[4px] border border-[#FFD6D2] bg-[#FFF1F0] px-2.5 py-0.5 text-[11px] font-medium text-[#B45353]">
                            {formatLabel(job.employment_type || "full_time")}
                          </span>
                        </div>

                        <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-[#5E6670]">
                          {job.description}
                        </p>
                      </div>

                      <div className="mt-5 grid grid-cols-2 gap-2.5">
                        <Link
                          href={applyHref}
                          className="inline-flex items-center justify-center rounded-[6px] bg-[#0A65CC] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#0852A6]"
                        >
                          Apply now
                        </Link>
                        <Link
                          href={targetHref}
                          className="inline-flex items-center justify-center rounded-[6px] border border-[#E4E5E8] bg-white px-3 py-2 text-xs font-semibold text-[#5E6670] transition hover:border-[#0A65CC] hover:text-[#0A65CC]"
                        >
                          Learn more
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Pagination Bar */}
              {totalPages > 1 && (
                <nav
                  aria-label="Jobs pagination"
                  className="mt-10 flex items-center justify-center gap-1.5"
                >
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => changePage(Math.max(1, currentPage - 1))}
                    aria-label="Previous page"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-[6px] border border-[#E4E5E8] bg-white text-[#5E6670] transition hover:border-[#0A65CC] hover:text-[#0A65CC] disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => changePage(n)}
                      aria-current={n === currentPage ? "page" : undefined}
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-[6px] border text-xs font-semibold transition ${
                        n === currentPage
                          ? "border-[#CFE0FF] bg-[#EEF4FF] text-[#0A65CC]"
                          : "border-[#E4E5E8] bg-white text-[#5E6670] hover:border-[#0A65CC] hover:text-[#0A65CC]"
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={currentPage >= totalPages}
                    onClick={() => changePage(Math.min(totalPages, currentPage + 1))}
                    aria-label="Next page"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-[6px] border border-[#E4E5E8] bg-white text-[#5E6670] transition hover:border-[#0A65CC] hover:text-[#0A65CC] disabled:opacity-40"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </nav>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

export default function JobsListPage(props: JobsListPageProps) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
          <div className="h-64 animate-pulse rounded-lg border border-[#E4E5E8] bg-[#F5F6F8]" />
        </div>
      }
    >
      <JobsPageInner {...props} />
    </Suspense>
  );
}
