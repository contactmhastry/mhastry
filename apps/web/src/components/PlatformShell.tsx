"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowRight,
  ArrowUp,
  BadgeCheck,
  Bookmark,
  ChevronDown,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Search,
  ShieldCheck,
  Sparkles,
  User,
  UserCheck,
  X,
} from "lucide-react";
import { useAuth } from "@/components/AuthContext";
import { BrandLogo } from "@/components/BrandLogo";
import { NotificationBell } from "@/components/NotificationBell";
import { isAdminAccount, isRecruiterAccount } from "@/lib/api";

interface NavDropdownItem {
  label: string;
  desc?: string;
  href: string;
}

interface NavMenuColumn {
  heading: string;
  items: NavDropdownItem[];
}

interface NavGroup {
  label: string;
  href: string;
  highlight?: boolean;
  locked?: boolean;
  items?: NavDropdownItem[];
  columns?: NavMenuColumn[];
}

export function PlatformShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const recruiterMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!profileMenuOpen) return;
    function handleOutside(e: MouseEvent) {
      if (recruiterMenuRef.current && !recruiterMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setProfileMenuOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [profileMenuOpen]);

  const isRecruiter = isRecruiterAccount(user);
  const isAdmin = isAdminAccount(user);
  const onRecruiterRoute = pathname === "/recruiter" || pathname.startsWith("/recruiter/");
  // Show the distinct Employer Zone navbar whenever signed in as a recruiter
  // OR while visiting any /recruiter/* page (including /recruiter/login and /recruiter/signup).
  const useRecruiterShell = isRecruiter || (onRecruiterRoute && !isAdmin);

  const showFooter = pathname === "/";
  const showMiniSearch = !useRecruiterShell && pathname !== "/" && pathname !== "/jobs";

  const workspaceHref = isAdmin
    ? "/admin"
    : useRecruiterShell
      ? "/recruiter"
      : "/dashboard";
  const workspaceLabel = isAdmin
    ? "Admin Console"
    : useRecruiterShell
      ? "Recruiter Hub"
      : "Candidate Hub";

  const studentNavGroups: NavGroup[] = [
    {
      label: "Jobs",
      href: "/jobs",
      columns: [
        {
          heading: "Popular categories",
          items: [
            { label: "IT jobs", href: "/jobs?category=it" },
            { label: "Sales jobs", href: "/jobs?category=sales" },
            { label: "Marketing jobs", href: "/jobs?category=marketing" },
            { label: "Data Science jobs", href: "/jobs?category=data-science" },
            { label: "HR jobs", href: "/jobs?category=hr" },
            { label: "Engineering jobs", href: "/jobs?category=engineering" },
          ],
        },
        {
          heading: "Jobs in demand",
          items: [
            { label: "Fresher jobs", href: "/jobs?demand=fresher" },
            { label: "MNC jobs", href: "/jobs?demand=mnc" },
            { label: "Remote jobs", href: "/jobs?work_mode=remote" },
            { label: "Work from home jobs", href: "/jobs?work_mode=remote&demand=wfh" },
            { label: "Walk-in jobs", href: "/jobs?work_mode=onsite&demand=walk-in" },
            { label: "Part-time jobs", href: "/jobs?employment_type=part_time" },
          ],
        },
        {
          heading: "Jobs by location",
          items: [
            { label: "Jobs in Delhi", href: "/jobs?city=Delhi" },
            { label: "Jobs in Mumbai", href: "/jobs?city=Mumbai" },
            { label: "Jobs in Bangalore", href: "/jobs?city=Bengaluru" },
            { label: "Jobs in Hyderabad", href: "/jobs?city=Hyderabad" },
            { label: "Jobs in Chennai", href: "/jobs?city=Chennai" },
            { label: "Jobs in Pune", href: "/jobs?city=Pune" },
          ],
        },
      ],
    },
    {
      label: "Opportunities",
      href: "/opportunities",
      items: [
        { label: "All Programs", desc: "Curated career programs", href: "/opportunities" },
        { label: "Internships", desc: "Early-career experience roles", href: "/opportunities/internships" },
        { label: "Fellowships", desc: "Structured research & leadership", href: "/opportunities/fellowships" },
        { label: "Hackathons", desc: "Competitive innovation challenges", href: "/opportunities/hackathons" },
        { label: "Scholarships", desc: "Merit and academic grants", href: "/opportunities/scholarships" },
      ],
    },
    {
      label: "Community",
      href: "/community",
    },
    {
      label: "MHAstry AI",
      href: "/ai",
      locked: true,
    },
  ];

  const activeNavGroups = studentNavGroups;

  const workspaceMenuItems: NavDropdownItem[] = isAdmin
    ? [{ label: "Admin Console", href: "/admin" }]
    : [
        { label: "Profile & Skills", href: "/dashboard" },
        { label: "Applications", href: "/dashboard/applications" },
      ];

  async function handleLogout() {
    setLoggingOut(true);
    setProfileMenuOpen(false);
    setMobileOpen(false);
    await logout({ redirectTo: "/" });
  }

  if (loggingOut) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white">
        <div className="flex flex-col items-center gap-3 text-sm font-medium text-[#5E6670]">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#E4E5E8] border-t-[#0A65CC]" />
          <span>Signing out…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#18191C]">
      {useRecruiterShell ? (
        <header className="sticky top-0 z-40 border-b border-[#E5E7EB] bg-white text-[#18191C]">
          <div className="flex h-16 w-full items-center justify-between gap-4 px-5 sm:h-[72px] sm:px-8 lg:px-10">
            {/* Left: MHAstry Logo */}
            <BrandLogo href="/recruiter" />

            {/* Right: Profile Icon with My Profile & Logout Dropdown */}
            <div className="flex items-center gap-3">
              {loading ? (
                <div className="h-10 w-10 animate-pulse rounded-full bg-[#E7F0FA]" />
              ) : user ? (
                <div className="relative flex items-center gap-3" ref={recruiterMenuRef}>
                  <span className="hidden text-[13.5px] font-medium text-[#474D6A] sm:inline">
                    Hi! {(user.full_name || "Recruiter").split(" ")[0]}
                  </span>
                  <button
                    type="button"
                    aria-label="Profile menu"
                    aria-expanded={profileMenuOpen}
                    onClick={() => setProfileMenuOpen((v) => !v)}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#D8E5F5] bg-[#E7F0FA] text-[#0A65CC] transition hover:border-[#0A65CC] hover:bg-[#DCEAF9] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0A65CC]"
                  >
                    <User className="h-5 w-5" strokeWidth={1.8} />
                  </button>

                  {profileMenuOpen && (
                    <div className="absolute right-0 top-full mt-2 w-44 rounded-[6px] border border-[#E5E7EB] bg-white py-1.5 shadow-[0_8px_24px_rgba(18,18,36,0.08)]">
                      <Link
                        href="/recruiter/verification"
                        onClick={() => setProfileMenuOpen(false)}
                        className="block px-4 py-2 text-[13px] font-medium text-[#18191C] transition hover:bg-[#F5F7FA] hover:text-[#0A65CC]"
                      >
                        My Profile
                      </Link>
                      <button
                        type="button"
                        onClick={handleLogout}
                        className="block w-full px-4 py-2 text-left text-[13px] font-medium text-[#18191C] transition hover:bg-red-50 hover:text-red-600"
                      >
                        Logout
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2.5">
                  <Link
                    href="/recruiter/login"
                    className="rounded-[6px] border border-[#CEE0F5] px-4 py-2 text-[13px] font-semibold text-[#0A65CC] transition hover:bg-[#E7F0FA]"
                  >
                    Employer Login
                  </Link>
                  <Link
                    href="/recruiter/signup"
                    className="rounded-[6px] bg-[#0A65CC] px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-[#0852A6]"
                  >
                    Register
                  </Link>
                </div>
              )}
            </div>
          </div>
        </header>
      ) : (
      <header
        className="sticky top-0 z-40 border-b border-[#E4E5E8] bg-white text-[#18191C] transition-colors"
        onMouseLeave={() => {
          setOpenMenu(null);
        }}
      >
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:h-[72px] sm:px-6 lg:px-8">
          {/* Left: Candidate Brand + Navigation */}
          <div className="flex items-center gap-5 lg:gap-7">
            <BrandLogo href="/" />

            <nav
              className="hidden md:flex items-center gap-0.5 lg:gap-1"
              aria-label="Candidate navigation"
            >
              {activeNavGroups.map((group) => {
                const active =
                  group.href === "/dashboard"
                    ? pathname === group.href
                    : pathname === group.href ||
                      (group.href !== "/" && pathname.startsWith(`${group.href}/`));
                const isOpen = openMenu === group.label;

                if (group.locked) {
                  return (
                    <div key={group.label} className="group relative">
                      <button
                        type="button"
                        disabled
                        aria-disabled="true"
                        title="Coming in next version"
                        className="relative inline-flex cursor-not-allowed items-center gap-1.5 whitespace-nowrap px-3 py-5 text-[13.5px] font-semibold text-[#94A3B8]"
                      >
                        <Lock className="h-3.5 w-3.5 text-[#94A3B8]" strokeWidth={2.2} />
                        <span>{group.label}</span>
                      </button>
                      <span className="pointer-events-none absolute left-1/2 top-full z-50 -translate-x-1/2 whitespace-nowrap rounded-md bg-[#18191C] px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity group-hover:opacity-100">
                        Coming in next version
                      </span>
                    </div>
                  );
                }

                return (
                  <div
                    key={group.label}
                    className="relative"
                    onMouseEnter={() => (group.items || group.columns) && setOpenMenu(group.label)}
                    onMouseLeave={() => setOpenMenu(null)}
                  >
                    <Link
                      href={group.href}
                      onClick={() => setOpenMenu(null)}
                      className={`relative inline-flex items-center gap-1 whitespace-nowrap px-3 py-5 text-[13.5px] font-semibold transition-colors ${
                        active
                          ? "text-[#0A65CC] after:absolute after:bottom-0 after:left-3 after:right-3 after:h-[2px] after:bg-[#0A65CC]"
                          : "text-[#5E6670] hover:text-[#18191C]"
                      }`}
                    >
                      {group.highlight && <Sparkles className="h-3.5 w-3.5 text-[#E0B03C]" />}
                      <span>{group.label}</span>
                      {(group.items || group.columns) && (
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform ${
                            isOpen ? "rotate-180 text-[#0A65CC]" : "text-[#717B9E]"
                          }`}
                        />
                      )}
                    </Link>

                    {/* 3-Column Mega Dropdown Panel (Jobs) */}
                    {group.columns && isOpen && (
                      <div className="absolute left-0 top-full z-50 w-[620px] rounded-2xl border border-[#E7E7F1] bg-white p-6 text-[#18191C] shadow-[0_18px_48px_rgba(18,18,36,0.14)]">
                        <div className="grid grid-cols-3 divide-x divide-[#E7E7F1]">
                          {group.columns.map((col, colIdx) => (
                            <div
                              key={col.heading}
                              className={
                                colIdx === 0 ? "pr-5" : colIdx === 1 ? "px-5" : "pl-5"
                              }
                            >
                              <p className="mb-3 text-[13.5px] font-bold text-[#121224]">
                                {col.heading}
                              </p>
                              <ul className="space-y-2">
                                {col.items.map((sub) => (
                                  <li key={`${col.heading}-${sub.label}`}>
                                    <Link
                                      href={sub.href}
                                      onClick={() => setOpenMenu(null)}
                                      className="block text-[13px] font-normal text-[#474D6A] transition hover:text-[#0A65CC]"
                                    >
                                      {sub.label}
                                    </Link>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Standard Hover Dropdown Panel */}
                    {group.items && isOpen && (
                      <div className="absolute left-0 top-full w-64 rounded-2xl border border-[#E7E7F1] bg-white p-2 text-[#121224] shadow-[0_14px_36px_rgba(18,18,36,0.14)]">
                        {group.items.map((sub) => (
                          <Link
                            key={`${sub.label}-${sub.href}`}
                            href={sub.href}
                            onClick={() => setOpenMenu(null)}
                            className="block rounded-xl px-3.5 py-2.5 transition hover:bg-[#F1F5FF]"
                          >
                            <p className="text-xs font-bold text-[#121224]">{sub.label}</p>
                            {sub.desc && (
                              <p className="mt-0.5 text-[11px] text-[#717B9E]">{sub.desc}</p>
                            )}
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>
          </div>

          {/* Right: Candidate Action Cluster */}
          <div className="hidden md:flex items-center gap-2.5">
            {showMiniSearch && (
              <Link
                href="/jobs"
                className="hidden lg:inline-flex items-center gap-2 rounded-full border border-[#E7E7F1] bg-[#F7F8FA] px-4 py-2 text-xs font-medium text-[#717B9E] transition hover:border-[#275DF5] hover:bg-white hover:text-[#121224]"
              >
                <Search className="h-3.5 w-3.5 text-[#275DF5]" />
                Search jobs here…
              </Link>
            )}

            {loading ? (
              <div className="h-9 w-40 animate-pulse rounded-lg bg-slate-100" />
            ) : user ? (
              <div className="flex items-center gap-1.5">
                {!user.email_verified && (
                  <Link
                    href="/verify-email"
                    className="mr-1 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100"
                  >
                    Verify Email
                  </Link>
                )}

                {/* Saved Jobs (Bookmark) */}
                <Link
                  href="/dashboard/saved"
                  aria-label="Saved Jobs"
                  title="Saved Jobs"
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-lg transition ${
                    pathname === "/dashboard/saved"
                      ? "bg-[#E7F0FA] text-[#0A65CC]"
                      : "text-[#2D2D2D] hover:bg-[#F3F4F6] hover:text-[#0A65CC]"
                  }`}
                >
                  <Bookmark className="h-[19px] w-[19px]" fill="currentColor" strokeWidth={1.5} />
                </Link>

                {/* Messages from Recruiters */}
                <Link
                  href="/messages"
                  aria-label="Messages"
                  title="Messages from Recruiters"
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-lg transition ${
                    pathname === "/messages"
                      ? "bg-[#E7F0FA] text-[#0A65CC]"
                      : "text-[#2D2D2D] hover:bg-[#F3F4F6] hover:text-[#0A65CC]"
                  }`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-[20px] w-[20px]"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path d="M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm3 6v2h10V9H7Zm0 4v2h7v-2H7Z" />
                  </svg>
                </Link>

                {/* Notifications Bell Dropdown */}
                <NotificationBell />

                {/* Profile Icon Dropdown (click only) */}
                <div className="relative" ref={recruiterMenuRef}>
                  <button
                    type="button"
                    aria-label="Profile menu"
                    aria-expanded={profileMenuOpen}
                    onClick={() => setProfileMenuOpen((v) => !v)}
                    className={`inline-flex h-10 w-10 items-center justify-center rounded-lg transition ${
                      profileMenuOpen
                        ? "bg-[#E7F0FA] text-[#0A65CC]"
                        : "text-[#2D2D2D] hover:bg-[#F3F4F6] hover:text-[#0A65CC]"
                    }`}
                  >
                    <User className="h-[20px] w-[20px]" fill="currentColor" strokeWidth={1.5} />
                  </button>

                  {profileMenuOpen && (
                    <div className="absolute right-0 top-full mt-2 w-60 rounded-2xl border border-[#E7E7F1] bg-white p-2 text-[#121224] shadow-[0_14px_36px_rgba(18,18,36,0.14)]">
                      <div className="border-b border-[#F0F1F6] px-3 py-2.5">
                        <p className="truncate text-xs font-extrabold text-[#121224]">{user.full_name}</p>
                        <p className="truncate text-[11px] text-[#717B9E]">{user.email}</p>
                        <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[#EEF4FF] px-2 py-0.5 text-[10px] font-bold uppercase text-[#275DF5]">
                          {isAdmin ? <ShieldCheck className="h-3 w-3" /> : <UserCheck className="h-3 w-3" />}
                          {isAdmin ? "Administrator" : "Candidate"}
                        </span>
                      </div>
                      <div className="py-1">
                        {workspaceMenuItems.map((item) => (
                          <Link
                            key={item.href}
                            href={item.href}
                            onClick={() => setProfileMenuOpen(false)}
                            className="block rounded-xl px-3 py-2 text-xs font-semibold text-[#474D6A] hover:bg-[#F1F5FF] hover:text-[#121224]"
                          >
                            {item.label}
                          </Link>
                        ))}
                      </div>
                      <div className="border-t border-[#F0F1F6] pt-1">
                        <button
                          type="button"
                          onClick={handleLogout}
                          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                        >
                          <LogOut className="h-3.5 w-3.5" />
                          Sign out
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Divider + Employers / Post Job */}
                <span className="mx-2 h-6 w-px bg-[#D4D2D0]" aria-hidden="true" />
                <Link
                  href="/recruiter/login"
                  className="whitespace-nowrap text-[13.5px] font-medium text-[#2D2D2D] transition hover:text-[#0A65CC]"
                >
                  Employers / Post Job
                </Link>
              </div>
            ) : (
              <div className="flex items-center gap-2.5">
                <Link
                  href="/login"
                  className="rounded-[6px] border border-[#CEE0F5] px-5 py-2 text-sm font-semibold text-[#0A65CC] transition hover:bg-[#E7F0FA]"
                >
                  Login
                </Link>
                <Link
                  href="/signup"
                  className="rounded-[6px] bg-[#0A65CC] px-5 py-2 text-sm font-semibold text-white transition hover:bg-[#0852A6]"
                >
                  Register
                </Link>
                <span className="mx-1.5 h-6 w-px bg-[#D4D2D0]" aria-hidden="true" />
                <Link
                  href="/recruiter/login"
                  className="whitespace-nowrap text-[13.5px] font-medium text-[#2D2D2D] transition hover:text-[#0A65CC]"
                >
                  Employers / Post Job
                </Link>
              </div>
            )}
          </div>

          {/* Mobile Notification + Menu Toggle */}
          <div className="flex items-center gap-2 md:hidden">
            {user && <NotificationBell />}
            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              className="inline-flex items-center justify-center rounded-full border border-[#E7E7F1] p-2 text-[#121224]"
              aria-label="Toggle navigation menu"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="max-h-[calc(100vh-64px)] overflow-y-auto border-t border-[#E7E7F1] bg-white px-4 py-4 text-[#121224] md:hidden">
            <div className="flex flex-col gap-3">
              {activeNavGroups.map((group) => (
                <div key={group.label} className="space-y-1">
                  {group.locked ? (
                    <div
                      aria-disabled="true"
                      className="flex cursor-not-allowed items-center justify-between rounded-xl px-3 py-2 text-sm font-extrabold text-[#94A3B8]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Lock className="h-4 w-4 text-[#94A3B8]" />
                        {group.label}
                      </span>
                      <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10px] font-semibold text-[#64748B]">
                        Next version
                      </span>
                    </div>
                  ) : (
                    <Link
                      href={group.href}
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-extrabold hover:bg-[#F1F5FF]"
                    >
                      {group.highlight && <Sparkles className="h-4 w-4 text-[#E0B03C]" />}
                      {group.label}
                    </Link>
                  )}
                  {group.columns && (
                    <div className="ml-4 grid grid-cols-1 gap-3 border-l border-[#E7E7F1] pl-3">
                      {group.columns.map((col) => (
                        <div key={col.heading}>
                          <p className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-[#767F8C]">
                            {col.heading}
                          </p>
                          {col.items.map((sub) => (
                            <Link
                              key={`${col.heading}-${sub.label}`}
                              href={sub.href}
                              onClick={() => setMobileOpen(false)}
                              className="block rounded-lg px-2 py-1.5 text-xs font-medium text-[#474D6A] hover:bg-[#F7F8FA] hover:text-[#0A65CC]"
                            >
                              {sub.label}
                            </Link>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                  {group.items && (
                    <div className="ml-4 flex flex-col gap-0.5 border-l border-[#E7E7F1] pl-3">
                      {group.items.slice(0, 4).map((sub) => (
                        <Link
                          key={`${sub.label}-${sub.href}`}
                          href={sub.href}
                          onClick={() => setMobileOpen(false)}
                          className="rounded-lg px-2 py-1.5 text-xs font-medium text-[#474D6A] hover:bg-[#F7F8FA] hover:text-[#275DF5]"
                        >
                          {sub.label}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              <div className="mt-2 flex flex-col gap-2 border-t border-[#F0F1F6] pt-3">
                {user ? (
                  <>
                    <Link
                      href={workspaceHref}
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center justify-center gap-2 rounded-full bg-[#275DF5] px-4 py-2.5 text-sm font-bold text-white"
                    >
                      <LayoutDashboard className="h-4 w-4" />
                      Open {workspaceLabel}
                    </Link>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex items-center justify-center gap-2 rounded-full border border-[#E7E7F1] px-3 py-2 text-sm font-semibold text-red-600"
                    >
                      <LogOut className="h-4 w-4" /> Sign out
                    </button>
                  </>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <Link
                      href="/login"
                      onClick={() => setMobileOpen(false)}
                      className="rounded-[6px] border border-[#CEE0F5] py-2.5 text-center text-sm font-semibold text-[#0A65CC]"
                    >
                      Login
                    </Link>
                    <Link
                      href="/signup"
                      onClick={() => setMobileOpen(false)}
                      className="rounded-[6px] bg-[#0A65CC] py-2.5 text-center text-sm font-semibold text-white"
                    >
                      Register
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </header>
      )}

      <main className="flex-1">{children}</main>

      {showFooter && (
        <footer className="relative overflow-hidden bg-white">
          {/* Smooth Top Wave into Pale-Blue Career Launch Banner */}
          <svg
            aria-hidden="true"
            viewBox="0 0 1440 72"
            preserveAspectRatio="none"
            className="block h-12 w-full sm:h-16"
          >
            <path
              d="M0,44 C260,84 560,0 880,32 C1140,58 1310,36 1440,18 L1440,72 L0,72 Z"
              fill="#EBF3FC"
            />
          </svg>

          {/* Pre-Footer Illustrated CTA Strip */}
          <div className="bg-[#EBF3FC]">
            <div className="mx-auto max-w-7xl px-4 pt-4 pb-6 sm:px-6 lg:px-8">
              <div className="grid items-center gap-8 lg:grid-cols-12">
                <div className="lg:col-span-5">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#0A65CC] shadow-xs">
                    <Sparkles className="h-3.5 w-3.5" />
                    Bridging Talent &amp; Opportunities
                  </span>
                  <h2
                    className="mt-4 text-3xl font-bold tracking-tight text-[#18191C] sm:text-4xl"
                    style={{ fontFamily: "Georgia, Cambria, 'Times New Roman', serif" }}
                  >
                    Ready to take the next step?
                  </h2>
                  <p className="mt-3 max-w-md text-sm leading-relaxed text-[#4B5B73]">
                    Discover verified positions, optimize your resume with unified AI, and connect with
                    peers and hiring teams in one trusted workspace.
                  </p>
                  <div className="mt-6 flex flex-wrap items-center gap-3">
                    <Link
                      href="/signup"
                      className="inline-flex items-center gap-2 rounded-full bg-[#0A65CC] px-7 py-3 text-xs font-bold text-white shadow-[0_10px_22px_rgba(10,101,204,0.28)] transition hover:bg-[#0852A6]"
                    >
                      Get Started Free <ArrowRight className="h-4 w-4" />
                    </Link>
                    <Link
                      href="/jobs"
                      className="inline-flex items-center gap-2 rounded-full border border-[#0A65CC]/40 bg-white px-6 py-3 text-xs font-bold text-[#0A65CC] transition hover:bg-[#DCEBFA]"
                    >
                      Explore Verified Jobs
                    </Link>
                  </div>
                </div>

                <div className="flex items-end justify-center lg:col-span-7 lg:justify-end">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/illustrations/footer-launch.jpg"
                    alt="Paper airplane soaring above a bridge connecting talent and opportunities"
                    className="w-full max-w-[640px] object-contain mix-blend-multiply select-none"
                  />
                </div>
              </div>
            </div>

            {/* Smooth Wave Transition into Deep Navy Footer */}
            <svg
              aria-hidden="true"
              viewBox="0 0 1440 64"
              preserveAspectRatio="none"
              className="block h-10 w-full sm:h-14"
            >
              <path
                d="M0,26 C320,76 680,-4 1060,34 C1240,52 1360,40 1440,26 L1440,64 L0,64 Z"
                fill="#0B1C48"
              />
            </svg>
          </div>

          {/* Main Deep-Navy Footer Canvas */}
          <div className="relative bg-[#0B1C48] text-blue-100">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 right-0 h-72 w-72 rounded-full bg-[#0A65CC]/25 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute bottom-0 left-0 h-64 w-64 rounded-full bg-[#0A65CC]/15 blur-3xl"
            />

            <div className="relative mx-auto max-w-7xl px-4 pb-10 pt-10 sm:px-6 lg:px-8">
              <div className="grid gap-10 lg:grid-cols-12">
                {/* Brand Column */}
                <div className="lg:col-span-4">
                  <BrandLogo href="/" onDark />
                  <p className="mt-4 max-w-sm text-xs leading-relaxed text-blue-100/80">
                    An enterprise career, opportunities, peer community, and unified AI recruitment
                    platform engineered for verified trust and human-led decisions.
                  </p>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[11px] font-medium text-blue-100">
                      <BadgeCheck className="h-3.5 w-3.5 text-[#7CB7FF]" />
                      Verified Employers
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[11px] font-medium text-blue-100">
                      <Lock className="h-3.5 w-3.5 text-[#7CB7FF]" />
                      Privacy First
                    </span>
                  </div>
                </div>

                {/* Structured Link Columns */}
                <div className="grid gap-8 sm:grid-cols-3 lg:col-span-8">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-white">
                      Platform
                    </p>
                    <ul className="mt-4 space-y-2.5 text-xs font-medium text-blue-100/80">
                      <li><Link href="/jobs" className="transition hover:text-white">Verified Jobs</Link></li>
                      <li><Link href="/jobs/remote" className="transition hover:text-white">Remote Roles</Link></li>
                      <li><Link href="/opportunities" className="transition hover:text-white">Opportunities</Link></li>
                      <li><Link href="/opportunities/hackathons" className="transition hover:text-white">Hackathons</Link></li>
                      <li><Link href="/opportunities/scholarships" className="transition hover:text-white">Scholarships</Link></li>
                      <li><Link href="/community" className="transition hover:text-white">Community</Link></li>
                    </ul>
                  </div>

                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-white">
                      Portals &amp; AI
                    </p>
                    <ul className="mt-4 space-y-2.5 text-xs font-medium text-blue-100/80">
                      <li><Link href="/ai" className="transition hover:text-white">MHAstry AI</Link></li>
                      <li><Link href="/ai/resumes" className="transition hover:text-white">Resume Studio</Link></li>
                      <li><Link href="/ai/cover-letters" className="transition hover:text-white">Cover Letters</Link></li>
                      <li><Link href="/dashboard" className="transition hover:text-white">Candidate Hub</Link></li>
                      <li><Link href="/login" className="transition hover:text-white">Candidate Login</Link></li>
                      <li><Link href="/recruiter/login" className="transition hover:text-white">Recruiter Login</Link></li>
                    </ul>
                  </div>

                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-white">
                      Legal &amp; Trust
                    </p>
                    <ul className="mt-4 space-y-2.5 text-xs font-medium text-blue-100/80">
                      <li><Link href="/policies" className="transition hover:text-white">Legal Center</Link></li>
                      <li><Link href="/privacy" className="transition hover:text-white">Privacy Policy</Link></li>
                      <li><Link href="/terms" className="transition hover:text-white">Terms of Service</Link></li>
                      <li><Link href="/ai-policy" className="transition hover:text-white">AI Policy</Link></li>
                      <li><Link href="/cookies" className="transition hover:text-white">Cookies</Link></li>
                      <li><Link href="/community-guidelines" className="transition hover:text-white">Guidelines</Link></li>
                      <li><Link href="/grievance" className="transition hover:text-white">Grievance</Link></li>
                    </ul>
                  </div>
                </div>
              </div>

              {/* Bottom Bar */}
              <div className="mt-10 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-6 text-[11px] text-blue-200/75 sm:flex-row">
                <p>© {new Date().getFullYear()} MHAstry™. All rights reserved.</p>
                <div className="flex items-center gap-4">
                  <span>Built for Candidates &amp; Verified Employers</span>
                  <button
                    type="button"
                    suppressHydrationWarning
                    onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                    className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:border-[#7CB7FF] hover:bg-[#0A65CC]"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                    Top
                  </button>
                </div>
              </div>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
