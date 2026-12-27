"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Award,
  BadgeCheck,
  BriefcaseBusiness,
  Building2,
  ChevronLeft,
  ChevronRight,
  Compass,
  FileCheck2,
  GraduationCap,
  Home,
  Laptop,
  LifeBuoy,
  MapPin,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { apiFetch, type JobItem, type PublicStats } from "@/lib/api";
import { BADGE_PALETTES, PREVIEW_SAMPLE_JOBS, type PreviewJob } from "@/lib/previewJobs";
import { useRealtimeTopics, useSupabaseTableChanges } from "@/lib/realtime";

const JOBS_PER_PAGE = 9;

function formatLabel(value: string): string {
  return value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function HomePage() {
  const router = useRouter();
  const [liveJobs, setLiveJobs] = useState<JobItem[]>([]);
  const [stats, setStats] = useState<PublicStats | null>(null);
  const [loading, setLoading] = useState(true);

  // Hero search bar inputs
  const [searchQuery, setSearchQuery] = useState("");
  const [searchCity, setSearchCity] = useState("");

  // Active filters for the Latest Jobs section
  const [activeQuery, setActiveQuery] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedLocations, setSelectedLocations] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [catSlide, setCatSlide] = useState(0);

  const refreshMarketplace = React.useCallback(async () => {
    try {
      const [jobsRes, statsRes] = await Promise.all([
        apiFetch<{ items: JobItem[] }>("/jobs?limit=100", { skipAuth: true }),
        apiFetch<PublicStats>("/stats/public", { skipAuth: true }).catch(() => null),
      ]);
      setLiveJobs(jobsRes.items || []);
      if (statsRes) setStats(statsRes);
    } catch {
      // ignore transient network errors
    }
  }, []);

  useRealtimeTopics(["public:marketplace"], (msg) => {
    if (["job.published", "employer.verified", "community.created", "opportunity.published"].includes(msg.event)) {
      void refreshMarketplace();
    }
  });
  useSupabaseTableChanges(["jobs", "opportunities"], () => {
    void refreshMarketplace();
  });

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [jobsRes, statsRes] = await Promise.all([
          apiFetch<{ items: JobItem[] }>("/jobs?limit=100", { skipAuth: true }),
          apiFetch<PublicStats>("/stats/public", { skipAuth: true }).catch(() => null),
        ]);
        if (!active) return;
        setLiveJobs(jobsRes.items || []);
        if (statsRes) setStats(statsRes);
      } catch {
        // Keep preview fallback state if backend is starting up
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  // Merge real live jobs first + preview listings so the 3x3 grid & pagination are richly populated
  const isShowingPreview = liveJobs.length < JOBS_PER_PAGE * 2;
  const allJobs: PreviewJob[] = useMemo(() => {
    const decoratedLive: PreviewJob[] = liveJobs.map((j, i) => {
      const pal = BADGE_PALETTES[i % BADGE_PALETTES.length];
      return { ...j, badgeBg: pal.bg, badgeColor: pal.color };
    });
    if (!isShowingPreview) return decoratedLive;
    return [...decoratedLive, ...PREVIEW_SAMPLE_JOBS];
  }, [liveJobs, isShowingPreview]);

  // Derive category & location facet counts from displayed jobs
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
    return allJobs.filter((j) => {
      if (q) {
        const hay = `${j.title} ${j.company_name} ${j.description} ${(j.required_skills || []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (selectedCategories.length > 0) {
        const jobTags = new Set([
          formatLabel(j.employment_type || "full_time"),
          j.work_mode ? formatLabel(j.work_mode) : "",
        ]);
        if (!selectedCategories.some((c) => jobTags.has(c))) return false;
      }
      if (selectedLocations.length > 0) {
        const loc = (j.city || j.country || "").trim().toLowerCase();
        if (!selectedLocations.some((l) => l.toLowerCase() === loc)) return false;
      }
      return true;
    });
  }, [allJobs, activeQuery, selectedCategories, selectedLocations]);

  const totalPages = Math.max(1, Math.ceil(filteredJobs.length / JOBS_PER_PAGE));
  const currentPage = Math.min(page, totalPages);
  const pagedJobs = filteredJobs.slice(
    (currentPage - 1) * JOBS_PER_PAGE,
    currentPage * JOBS_PER_PAGE
  );

  function handleHeroSearch(e: React.FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set("q", searchQuery.trim());
    if (searchCity.trim()) params.set("city", searchCity.trim());
    const qs = params.toString();
    router.push(qs ? `/jobs?${qs}` : "/jobs");
  }

  function toggleCategory(label: string) {
    setPage(1);
    setSelectedCategories((prev) =>
      prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label]
    );
  }

  function toggleLocation(loc: string) {
    setPage(1);
    setSelectedLocations((prev) =>
      prev.includes(loc) ? prev.filter((x) => x !== loc) : [...prev, loc]
    );
  }

  function clearAllFilters() {
    setActiveQuery("");
    setSelectedCategories([]);
    setSelectedLocations([]);
    setPage(1);
  }

  function changePage(nextPage: number) {
    setPage(nextPage);
    document.getElementById("latest-jobs-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const statCards = [
    { label: "Verified Jobs", value: stats ? stats.verified_jobs.toLocaleString("en-IN") : "—", icon: BriefcaseBusiness, featured: false, href: "/jobs" },
    { label: "Verified Employers", value: stats ? stats.verified_employers.toLocaleString("en-IN") : "—", icon: Building2, featured: true, href: "/jobs" },
    { label: "Opportunities", value: stats ? stats.opportunities.toLocaleString("en-IN") : "—", icon: Trophy, featured: false, href: "/opportunities" },
    { label: "Candidates", value: stats ? stats.students.toLocaleString("en-IN") : "—", icon: Users, featured: false, href: "/signup" },
  ];

  const hasFilters = Boolean(activeQuery || selectedCategories.length || selectedLocations.length);

  const popularCategorySlides = useMemo(() => {
    const countFor = (needle: string) =>
      allJobs.filter(
        (j) =>
          j.work_mode?.toLowerCase() === needle ||
          j.employment_type?.toLowerCase() === needle
      ).length;

    const allCats = [
      {
        label: "Remote Roles",
        count: `${countFor("remote")} jobs`,
        desc: "Work-from-anywhere verified positions across engineering, design, and operations.",
        href: "/jobs/remote",
        icon: Home,
      },
      {
        label: "Hybrid Roles",
        count: `${countFor("hybrid")} jobs`,
        desc: "Flexible office and remote schedules with verified hiring teams.",
        href: "/jobs/hybrid",
        icon: Laptop,
      },
      {
        label: "Onsite Roles",
        count: `${countFor("onsite")} jobs`,
        desc: "Full-time and in-office corporate opportunities across major hubs.",
        href: "/jobs/onsite",
        icon: Building2,
      },
      {
        label: "Internships",
        count: `${countFor("internship")} jobs`,
        desc: "Early-career internships and hands-on industry training programs.",
        href: "/opportunities/internships",
        icon: GraduationCap,
      },
      {
        label: "Fellowships",
        count: "Explore",
        desc: "Structured research, leadership, and career-accelerator fellowships.",
        href: "/opportunities/fellowships",
        icon: Award,
      },
      {
        label: "Hackathons",
        count: "Explore",
        desc: "Competitive innovation challenges with native in-platform applications.",
        href: "/opportunities/hackathons",
        icon: Trophy,
      },
      {
        label: "Scholarships",
        count: "Explore",
        desc: "Merit-based and academic grants published directly by organizations.",
        href: "/opportunities/scholarships",
        icon: Sparkles,
      },
      {
        label: "Resume Studio",
        count: "AI Tool",
        desc: "Generate ATS-aligned PDF and Word resumes tailored to target roles.",
        href: "/ai/resumes",
        icon: FileCheck2,
      },
    ];
    return [allCats.slice(0, 4), allCats.slice(4, 8)];
  }, [allJobs]);

  return (
    <div className="bg-white">
      {/* Hero + Integrated Live Stats Band */}
      <section className="mastry-hero-band border-b border-[#E4E5E8]/70">
        <div className="mx-auto max-w-7xl px-4 pb-12 pt-10 sm:px-6 lg:px-8 lg:pb-14 lg:pt-14">
          <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-8">
            <div className="lg:col-span-6">
              <h1 className="text-4xl font-bold leading-[1.14] tracking-tight text-[#18191C] sm:text-5xl">
                Find your next career opportunity.
              </h1>
              <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-[#5E6670] sm:text-base">
                Verified Hiring, Professional Community &amp;{" "}
                <span className="font-semibold text-[#0A65CC]">One Unified AI</span> —
                bridging talent and opportunities across one trusted platform.
              </p>

              <form
                onSubmit={handleHeroSearch}
                className="naukri-search-bar mt-7 flex flex-col gap-2 rounded-lg border border-[#E4E5E8] bg-white p-2 sm:flex-row sm:items-center sm:gap-0"
              >
                <div className="flex flex-1 items-center gap-2.5 px-3 py-2">
                  <Search className="h-[18px] w-[18px] shrink-0 text-[#0A65CC]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Enter role, skill, or company"
                    className="w-full bg-transparent text-sm text-[#18191C] placeholder:text-[#767F8C] outline-none"
                  />
                </div>

                <div className="hidden h-7 w-px bg-[#E4E5E8] sm:mx-1.5 sm:block" />

                <div className="flex items-center gap-2 px-3 py-2 sm:w-44">
                  <MapPin className="h-[18px] w-[18px] shrink-0 text-[#0A65CC]" />
                  <input
                    type="text"
                    value={searchCity}
                    onChange={(e) => setSearchCity(e.target.value)}
                    placeholder="Your location"
                    className="w-full bg-transparent text-sm text-[#18191C] placeholder:text-[#767F8C] outline-none"
                  />
                </div>

                <button
                  type="submit"
                  className="shrink-0 rounded-[6px] bg-[#0A65CC] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#0852A6]"
                >
                  Find Job
                </button>
              </form>

              <div className="mt-3.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#767F8C]">
                <span>Suggestion:</span>
                <Link href="/jobs/remote" className="font-medium text-[#5E6670] hover:text-[#0A65CC]">Remote,</Link>
                <Link href="/opportunities/internships" className="font-medium text-[#5E6670] hover:text-[#0A65CC]">Internships,</Link>
                <Link href="/opportunities/hackathons" className="font-semibold text-[#0A65CC] hover:underline">Hackathons,</Link>
                <Link href="/opportunities/scholarships" className="font-medium text-[#5E6670] hover:text-[#0A65CC]">Scholarships,</Link>
                <Link href="/ai/resumes" className="font-medium text-[#5E6670] hover:text-[#0A65CC]">Resume Studio</Link>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Link
                  href="/signup"
                  className="inline-flex items-center gap-1.5 rounded-[6px] bg-[#18191C] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#0A65CC]"
                >
                  Join MHAstry <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <Link
                  href="/ai"
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#CEE0F5] bg-white px-4 py-2.5 text-xs font-semibold text-[#0A65CC] transition hover:bg-[#E7F0FA]"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Launch MHAstry AI
                </Link>
                <span className="text-xs text-[#767F8C]">
                  Already registered?{" "}
                  <Link href="/login" className="font-semibold text-[#0A65CC] hover:underline">
                    Sign in
                  </Link>
                </span>
              </div>
            </div>

            <div className="flex items-center justify-center lg:col-span-6">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/illustrations/hero-career.png"
                alt="Candidate discovering hiring opportunities on MHAstry"
                className="w-full max-w-[500px] object-contain mix-blend-multiply select-none"
              />
            </div>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {statCards.map((card) => {
              const Icon = card.icon;
              return (
                <Link
                  key={card.label}
                  href={card.href}
                  className={`jobpilot-stat-card group flex items-center gap-4 rounded-lg p-5 ${
                    card.featured ? "shadow-[0_12px_32px_rgba(0,44,109,0.08)] border-[#E4E5E8]" : ""
                  }`}
                >
                  <span
                    className={`inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-[6px] transition ${
                      card.featured
                        ? "bg-[#0A65CC] text-white"
                        : "bg-[#E7F0FA] text-[#0A65CC] group-hover:bg-[#0A65CC] group-hover:text-white"
                    }`}
                  >
                    <Icon className="h-6 w-6" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-mono text-2xl font-bold tracking-tight text-[#18191C]">
                      {card.value}
                    </p>
                    <p className="truncate text-xs font-medium text-[#767F8C]">
                      {card.label}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* For Employers / For Candidate (Light Blue Theme) + Popular Category Carousel */}
      <section className="bg-white border-b border-[#E4E5E8]/70">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 space-y-14">
          {/* Dual Light-Blue CTA Feature Cards */}
          <div className="grid gap-6 md:grid-cols-2">
            <div className="relative overflow-hidden rounded-2xl border border-[#D4E4F7] bg-[#E7F0FA] px-7 py-7 sm:py-5 sm:pl-8 sm:pr-2 flex items-center justify-between gap-2 min-h-[250px]">
              <div className="relative z-10 max-w-[230px]">
                <h2 className="text-2xl font-bold tracking-tight text-[#18191C]">
                  For Employers
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#4B5B73]">
                  Find verified professionals across skills, roles, and locations.
                </p>
                <div className="mt-5 flex flex-wrap items-center gap-2.5">
                  <Link
                    href="/recruiter/signup"
                    className="inline-flex items-center justify-center rounded-full bg-[#0A65CC] px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0852A6]"
                  >
                    Post jobs for Free
                  </Link>
                  <Link
                    href="/recruiter/login"
                    className="inline-flex items-center justify-center rounded-full border border-[#0A65CC] bg-white px-5 py-2.5 text-xs font-semibold text-[#0A65CC] transition hover:bg-[#DCEBFA]"
                  >
                    Recruiter Login
                  </Link>
                </div>
              </div>
              <div className="hidden sm:flex shrink-0 items-center justify-end w-[260px] h-[220px] md:w-[230px] lg:w-[320px] lg:h-[250px] -my-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/illustrations/for-employers.png"
                  alt="Employer hiring on MHAstry"
                  className="h-full w-full object-contain scale-[1.25] origin-center mix-blend-multiply select-none"
                />
              </div>
            </div>

            <div className="relative overflow-hidden rounded-2xl border border-[#D4E4F7] bg-[#E7F0FA] px-7 py-7 sm:py-5 sm:pl-8 sm:pr-2 flex items-center justify-between gap-2 min-h-[250px]">
              <div className="relative z-10 max-w-[230px]">
                <h2 className="text-2xl font-bold tracking-tight text-[#18191C]">
                  For Candidate
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#4B5B73]">
                  Build your professional profile, tailor resumes, and apply to verified roles.
                </p>
                <Link
                  href="/dashboard/resumes"
                  className="mt-5 inline-flex items-center justify-center rounded-full bg-[#0A65CC] px-6 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0852A6]"
                >
                  Upload your CV
                </Link>
              </div>
              <div className="hidden sm:flex shrink-0 items-center justify-end w-[260px] h-[220px] md:w-[230px] lg:w-[320px] lg:h-[250px] -my-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/illustrations/for-candidates.png"
                  alt="Candidate uploading CV on MHAstry"
                  className="h-full w-full object-contain scale-[1.22] origin-center mix-blend-multiply select-none"
                />
              </div>
            </div>
          </div>

          {/* Popular Category Carousel (Blue Theme) */}
          <div>
            <div className="mb-7 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-[#18191C] sm:text-[28px]">
                  Popular category
                </h2>
                <p className="mt-1 text-sm text-[#5E6670]">
                  {stats ? `${stats.verified_jobs} verified roles live` : `${liveJobs.length} verified roles live`} · {allJobs.length} listings shown
                </p>
              </div>
              <Link
                href="/jobs"
                className="text-sm font-semibold text-[#0A65CC] underline underline-offset-4 transition hover:text-[#0852A6]"
              >
                View all categories
              </Link>
            </div>

            <div className="relative">
              <button
                type="button"
                aria-label="Previous categories"
                onClick={() => setCatSlide((s) => (s === 0 ? popularCategorySlides.length - 1 : s - 1))}
                className="hidden sm:inline-flex absolute -left-4 top-1/2 z-10 h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-[#E4E5E8] bg-white text-[#5E6670] shadow-sm transition hover:border-[#0A65CC] hover:text-[#0A65CC]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {popularCategorySlides[catSlide].map((cat) => {
                  const Icon = cat.icon;
                  return (
                    <Link
                      key={cat.label}
                      href={cat.href}
                      className="group rounded-xl border border-[#E3ECF8] bg-[#F2F6FC] p-6 transition hover:border-[#0A65CC]/40 hover:bg-[#E7F0FA]/70 hover:shadow-[0_10px_28px_rgba(10,101,204,0.08)]"
                    >
                      <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#0A65CC] text-white shadow-xs transition group-hover:bg-[#0852A6]">
                        <Icon className="h-5 w-5" />
                      </span>
                      <h3 className="mt-5 text-[15px] font-bold text-[#18191C] group-hover:text-[#0A65CC]">
                        {cat.label}
                      </h3>
                      <p className="mt-1 text-xs font-medium text-[#5E6670]">{cat.count}</p>
                      <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#767F8C]">
                        {cat.desc}
                      </p>
                    </Link>
                  );
                })}
              </div>

              <button
                type="button"
                aria-label="Next categories"
                onClick={() => setCatSlide((s) => (s + 1) % popularCategorySlides.length)}
                className="hidden sm:inline-flex absolute -right-4 top-1/2 z-10 h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-[#E4E5E8] bg-white text-[#5E6670] shadow-sm transition hover:border-[#0A65CC] hover:text-[#0A65CC]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Carousel Dots */}
            <div className="mt-6 flex items-center justify-center gap-2">
              {popularCategorySlides.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Category slide ${idx + 1}`}
                  onClick={() => setCatSlide(idx)}
                  className={`h-2 rounded-full transition-all ${
                    idx === catSlide ? "w-5 bg-[#0A65CC]" : "w-2 bg-[#CBD5E1] hover:bg-[#94A3B8]"
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Clean Filter Sidebar + 3x3 Latest Jobs Grid + Pagination */}
      <section id="latest-jobs-section" className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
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
                        setPage(1);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#CFE0FF] bg-[#EEF4FF] px-3 py-1 text-xs font-medium text-[#0A65CC]"
                    >
                      {activeQuery} <X className="h-3 w-3" />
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
                <p className="mt-2 text-xs text-[#767F8C]">Showing all {filteredJobs.length} positions</p>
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

            {/* Search by Location */}
            <div>
              <h3 className="text-sm font-bold text-[#18191C]">Search by Location</h3>
              <div className="mt-3 space-y-2.5">
                {locationOptions.map(([loc, count]) => {
                  const checked = selectedLocations.includes(loc);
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
          </aside>

          {/* Right 3x3 Latest Jobs Grid */}
          <div className="lg:col-span-9">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-[#18191C] sm:text-[28px]">
                  Latest jobs
                </h2>
                <p className="mt-1 text-sm text-[#5E6670]">
                  Get your desired job from verified companies
                </p>
              </div>
              <p className="text-xs font-medium text-[#767F8C]">
                Page {currentPage} of {totalPages} · Showing {pagedJobs.length} of {filteredJobs.length}
              </p>
            </div>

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
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="mt-5 rounded-[6px] border border-[#CEE0F5] bg-white px-5 py-2 text-xs font-semibold text-[#0A65CC] hover:bg-[#E7F0FA]"
                >
                  Clear Filters
                </button>
              </div>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {pagedJobs.map((job) => {
                    const targetHref = job.isPreview ? "/jobs" : `/jobs/${job.slug || job.id}`;
                    return (
                      <article
                        key={job.id}
                        className="naukri-card flex flex-col justify-between rounded-lg p-5"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div
                              style={{ backgroundColor: job.badgeBg || "#E7F0FA", color: job.badgeColor || "#0A65CC" }}
                              className="flex h-11 w-11 items-center justify-center rounded-md text-base font-extrabold"
                            >
                              {(job.company_name || "M")[0]?.toUpperCase()}
                            </div>
                            {job.isPreview ? (
                              <span className="rounded-[4px] bg-[#F5F6F8] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#767F8C]">
                                Preview
                              </span>
                            ) : (
                              job.company_verified && (
                                <span
                                  title="Verified employer"
                                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#0A65CC]"
                                >
                                  <BadgeCheck className="h-4 w-4" />
                                </span>
                              )
                            )}
                          </div>

                          <h3 className="mt-4 line-clamp-1 text-[15px] font-bold text-[#18191C]">
                            {job.title}
                          </h3>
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
                            href={targetHref}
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
                  <nav aria-label="Jobs pagination" className="mt-10 flex items-center justify-center gap-1.5">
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

                {isShowingPreview && (
                  <p className="mt-6 text-center text-[11px] text-[#767F8C]">
                    Preview layout mode: sample listings tagged &ldquo;Preview&rdquo; are shown locally so you can review the 3×3 grid, filters, and pagination without modifying the database.
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      </section>

      {/* What We Do + Join the Community — Exact Organic Flow in MHAstry Blue Theme */}
      <section className="relative overflow-hidden bg-white pt-16 pb-24 lg:pt-20 lg:pb-28">
        <div className="relative mx-auto max-w-[1320px] px-4 sm:px-6 lg:px-8">
          {/* Origami paper airplanes gliding across white space above the blob */}
          <svg
            aria-hidden="true"
            viewBox="0 0 1200 88"
            className="pointer-events-none mx-auto hidden h-[72px] w-full sm:block"
          >
            {/* Left plane */}
            <g transform="translate(470, 18) rotate(3)">
              <polygon points="0,0 142,52 46,32" fill="#ECEFF3" />
              <polygon points="0,0 46,32 34,48" fill="#DDE2E8" />
              <polygon points="46,32 142,52 56,42" fill="#E4E8EE" />
            </g>
            {/* Right plane */}
            <g transform="translate(825, 14) rotate(-5)">
              <polygon points="112,0 0,56 76,28" fill="#ECEFF3" />
              <polygon points="112,0 76,28 88,46" fill="#DDE2E8" />
            </g>
            {/* Small trailing dart */}
            <polygon points="1010,68 1048,52 1035,72" fill="#E2E7EE" />
          </svg>

          {/* Contained Organic Blob Container */}
          <div className="relative mx-auto max-w-[1220px] px-6 pt-16 pb-24 sm:px-14 lg:px-20">
            {/* Perfect Unstretched CSS Translucent Circles (guaranteed circular on all screens) */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-[7%] top-[3%] z-0 hidden h-44 w-44 rounded-full bg-[#DCEBFB]/75 md:block"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-[10%] bottom-[4%] z-0 hidden h-56 w-56 rounded-full bg-[#D9EBFB]/75 md:block"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-[9%] bottom-[13%] z-0 hidden h-36 w-36 rounded-full bg-[#CFE5FB]/80 md:block"
            />

            {/* Main Organic Multi-Lobe Blue Blob (aspect-preserved, wider frame) */}
            <svg
              aria-hidden="true"
              viewBox="0 0 1000 760"
              preserveAspectRatio="xMidYMid meet"
              className="pointer-events-none absolute inset-0 z-0 h-full w-full scale-x-[1.12] scale-y-[1.05]"
            >
              <defs>
                <linearGradient id="mhastryBlobGrad" x1="12%" y1="0%" x2="88%" y2="100%">
                  <stop offset="0%" stopColor="#EFF6FE" />
                  <stop offset="50%" stopColor="#D6E8FC" />
                  <stop offset="100%" stopColor="#B8D7FA" />
                </linearGradient>
              </defs>
              <path
                d="M175,32 C275,-6 385,32 448,136 C498,218 602,208 692,174 C822,124 942,146 966,248 C988,342 894,386 908,458 C922,538 884,622 820,632 C774,640 748,592 698,608 C612,634 558,724 462,720 C362,716 308,632 222,582 C152,542 32,556 18,466 C6,396 98,334 88,234 C76,124 88,64 175,32 Z"
                fill="url(#mhastryBlobGrad)"
              />
            </svg>

            {/* Crisp Small Accent Circle sitting on lower-left notch */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-[2%] top-[60%] z-10 hidden h-20 w-20 rounded-full bg-[#C6E0FA]/80 sm:block"
            />

            {/* Foreground Content Inside Blob */}
            <div className="relative z-10">
              {/* Top Row: Editorial Text Left + Pure-White Seamless Illustration Right */}
              <div className="grid items-center gap-8 md:grid-cols-12 md:gap-4">
                <div className="md:col-span-6 lg:pl-10">
                  <h2
                    className="text-3xl font-bold tracking-tight text-[#18191C] sm:text-[32px]"
                    style={{ fontFamily: "Georgia, Cambria, 'Times New Roman', serif" }}
                  >
                    What We Do
                  </h2>
                  <p className="mt-2.5 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#4B5B73]">
                    Bridging Talent &amp; Opportunities
                  </p>
                  <p className="mt-5 max-w-[440px] text-[13px] leading-[1.7] text-[#4B5B73]">
                    MHAstry™ connects verified employers, ambitious candidates, and our centralized AI
                    workspace designed to elevate hiring and career readiness.
                  </p>
                  <p className="mt-3 max-w-[440px] text-[13px] leading-[1.7] text-[#4B5B73]">
                    Our platform plays a vital role in building trusted communities where talent discovers
                    verified roles, optimizes ATS-aligned resumes, and engages directly with hiring teams.
                  </p>
                  <Link
                    href="/ai"
                    className="mt-6 inline-flex items-center justify-center rounded-full bg-[#0A65CC] px-8 py-2.5 text-xs font-bold text-white shadow-[0_10px_22px_rgba(10,101,204,0.28)] transition hover:bg-[#0852A6]"
                  >
                    Tell Me More
                  </Link>
                </div>

                <div className="flex items-center justify-center md:col-span-6 md:justify-end">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/illustrations/what-we-do.png"
                    alt="Collaborative innovation and career solutions on MHAstry"
                    className="w-full max-w-[400px] object-contain mix-blend-multiply select-none"
                  />
                </div>
              </div>

              {/* 2x2 Floating Wide Rectangular White Cards */}
              <div className="mx-auto mt-16 grid max-w-[820px] gap-7 sm:grid-cols-2">
                {[
                  {
                    title: "Verified Hiring Pipeline",
                    desc: "Every employer profile and job requisition is verified before publishing so candidates apply with trust.",
                    icon: ShieldCheck,
                    color: "#0A65CC",
                  },
                  {
                    title: "Career & ATS Growth",
                    desc: "Generate truthful, job-specific resumes in PDF and Word formats tailored directly to each role.",
                    icon: TrendingUp,
                    color: "#0284C7",
                  },
                  {
                    title: "AI-Assisted Evaluation",
                    desc: "Rank qualified applicants by keyword alignment and mandatory criteria while keeping decisions human-led.",
                    icon: FileCheck2,
                    color: "#1D4ED8",
                  },
                  {
                    title: "Unified Career Support",
                    desc: "Prepare for interviews, explore programs, and get structured guidance from our central AI workspace.",
                    icon: LifeBuoy,
                    color: "#0369A1",
                  },
                ].map((card) => {
                  const Icon = card.icon;
                  return (
                    <div
                      key={card.title}
                      className="rounded-[10px] bg-white px-9 py-9 shadow-[0_18px_42px_rgba(10,101,204,0.10)] transition hover:-translate-y-0.5 hover:shadow-[0_22px_48px_rgba(10,101,204,0.16)]"
                    >
                      <div className="flex justify-center">
                        <Icon className="h-10 w-10" style={{ color: card.color }} strokeWidth={1.75} />
                      </div>
                      <h3 className="mt-4 text-center text-[15px] font-bold text-[#18191C]">
                        {card.title}
                      </h3>
                      <p className="mt-2.5 text-left text-xs leading-[1.65] text-[#64748B]">
                        {card.desc}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Floating Gradient Oval & Transition Portal Accent (matches reference between sections) */}
          <div className="relative mx-auto mt-6 h-36 max-w-[1160px]">
            <div
              aria-hidden="true"
              className="mx-auto h-[72px] w-[112px] rounded-full bg-gradient-to-br from-[#EDF5FE] via-[#D4E6FB] to-[#B7D6FA] opacity-90"
            />
            <div
              aria-hidden="true"
              className="absolute left-[34%] bottom-0 hidden h-[42px] w-[62px] rounded-full bg-gradient-to-br from-[#F2F7FD] to-[#DCEBFA] sm:block"
            />
            {/* Charming blue portal sign-post linking to Community */}
            <Link
              href="/community"
              aria-label="Follow us into the Community"
              className="group absolute right-[18%] bottom-0 hidden flex-col items-center sm:flex"
            >
              <span className="inline-flex items-center gap-1 rounded-[4px] bg-[#0A65CC] px-3 py-1 text-[10px] font-bold text-white shadow-sm transition group-hover:-translate-y-0.5 group-hover:bg-[#0852A6]">
                Follow Us <ArrowRight className="h-3 w-3" />
              </span>
              <span className="h-3 w-1.5 bg-[#0A65CC]" />
              <span className="h-4 w-24 rounded-full bg-[#18191C]/80 shadow-inner" />
            </Link>
          </div>

          {/* Join the Community — Clean White Split */}
          <div className="mx-auto mt-6 max-w-[1160px]">
            <div className="grid items-center gap-12 lg:grid-cols-12">
              <div className="flex items-center justify-center lg:col-span-6">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/illustrations/join-community.png"
                  alt="Professionals collaborating inside the MHAstry community"
                  className="w-full max-w-[500px] object-contain mix-blend-multiply select-none"
                />
              </div>

              <div className="lg:col-span-6 lg:pl-10">
                <h2
                  className="text-3xl font-bold tracking-tight text-[#18191C] sm:text-[34px]"
                  style={{ fontFamily: "Georgia, Cambria, 'Times New Roman', serif" }}
                >
                  Join the Community
                </h2>
                <p className="mt-2.5 text-[11px] font-bold uppercase tracking-[0.14em] text-[#4B5B73]">
                  More Space in Your Career
                </p>
                <p className="mt-5 max-w-[420px] text-[13px] leading-[1.7] text-[#5E6670]">
                  Become part of a growing community of motivated candidates, mentors, and professionals
                  exchanging verified openings, practical ideas, and interview experiences every day.
                </p>
                <p className="mt-3 max-w-[420px] text-[13px] leading-[1.7] text-[#5E6670]">
                  At MHAstry™, discover your next opportunity, share your progress, and grow with peers
                  who move their careers forward with clarity.
                </p>
                <Link
                  href="/jobs"
                  className="mt-6 inline-flex items-center justify-center rounded-full bg-[#0A65CC] px-8 py-2.5 text-xs font-bold text-white shadow-[0_10px_22px_rgba(10,101,204,0.28)] transition hover:bg-[#0852A6]"
                >
                  Check Positions
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
