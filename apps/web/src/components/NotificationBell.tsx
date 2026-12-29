"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, BriefcaseBusiness, Calendar, CheckCheck, Info } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/components/AuthContext";
import { useRealtimeTopics } from "@/lib/realtime";

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  kind: string;
  read: boolean;
  action_url?: string | null;
  created_at: string;
}

function formatTimeAgo(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function kindIcon(kind: string) {
  const k = kind.toLowerCase();
  if (k.includes("interview")) return <Calendar className="h-4 w-4 text-[#0A65CC]" />;
  if (k.includes("application") || k.includes("opportunity") || k.includes("recruiter")) {
    return <BriefcaseBusiness className="h-4 w-4 text-[#0A65CC]" />;
  }
  return <Info className="h-4 w-4 text-[#5E6670]" />;
}

export function NotificationBell() {
  const { user } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const fetchNotifications = useCallback(async () => {
    if (!user) return;
    try {
      const data = await apiFetch<NotificationItem[]>("/notifications");
      setItems(Array.isArray(data) ? data : []);
    } catch {
      // Keep previous list on transient errors
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    async function init() {
      try {
        const data = await apiFetch<NotificationItem[]>("/notifications");
        if (active) setItems(Array.isArray(data) ? data : []);
      } catch {
        // Ignore transient errors on initial load
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [user]);

  useRealtimeTopics(user ? [`user:${user.id}`] : [], () => {
    void fetchNotifications();
  });

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  if (!user) return null;

  const unreadCount = items.filter((n) => !n.read).length;
  const previewItems = items.slice(0, 6);

  async function toggleOpen() {
    const next = !open;
    setOpen(next);
    if (next) {
      setLoading(true);
      await fetchNotifications();
      setLoading(false);
    }
  }

  async function handleMarkAllRead() {
    setMarkingAll(true);
    try {
      await apiFetch("/notifications/read-all", { method: "POST" });
      setItems((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch {
      // ignore
    } finally {
      setMarkingAll(false);
    }
  }

  async function handleClickNotification(item: NotificationItem) {
    if (!item.read) {
      setItems((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, read: true } : n))
      );
      try {
        await apiFetch(`/notifications/${item.id}/read`, { method: "POST" });
      } catch {
        // ignore
      }
    }
    setOpen(false);
    const dest = item.action_url && item.action_url.startsWith("/") ? item.action_url : "/notifications";
    router.push(dest);
  }

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => void toggleOpen()}
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : "Notifications"}
        aria-expanded={open}
        title="Notifications"
        className={`relative inline-flex h-10 w-10 items-center justify-center rounded-lg transition ${
          open
            ? "bg-[#E7F0FA] text-[#0A65CC]"
            : "text-[#2D2D2D] hover:bg-[#F3F4F6] hover:text-[#0A65CC]"
        }`}
      >
        <Bell className="h-[20px] w-[20px]" fill="currentColor" strokeWidth={1.5} />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-[17px] items-center justify-center rounded-full bg-[#0A65CC] px-1 text-[10px] font-bold leading-[17px] text-white shadow-xs">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-80 overflow-hidden rounded-xl border border-[#E4E5E8] bg-white text-[#18191C] shadow-[0_14px_36px_rgba(18,18,36,0.14)] sm:w-96">
          <div className="flex items-center justify-between border-b border-[#E4E5E8] px-4 py-3">
            <div className="flex items-center gap-2">
              <p className="text-sm font-bold text-[#18191C]">Notifications</p>
              {unreadCount > 0 && (
                <span className="rounded-full bg-[#E7F0FA] px-2 py-0.5 text-[10px] font-bold text-[#0A65CC]">
                  {unreadCount} new
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={markingAll}
                onClick={() => void handleMarkAllRead()}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0A65CC] hover:underline disabled:opacity-50"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-[#F0F1F6]">
            {loading && previewItems.length === 0 ? (
              <div className="space-y-3 p-4">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-12 animate-pulse rounded-lg bg-[#F5F6F8]" />
                ))}
              </div>
            ) : previewItems.length === 0 ? (
              <div className="px-5 py-8 text-center">
                <Bell className="mx-auto h-7 w-7 text-[#94A3B8]" />
                <p className="mt-2 text-xs font-semibold text-[#18191C]">No notifications yet</p>
                <p className="mt-1 text-[11px] leading-relaxed text-[#767F8C]">
                  Updates from recruiters on your job applications and interviews will appear here.
                </p>
              </div>
            ) : (
              previewItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void handleClickNotification(item)}
                  className={`flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-[#F5F7FA] ${
                    item.read ? "bg-white" : "bg-[#F4F8FD]"
                  }`}
                >
                  <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E7F0FA]">
                    {kindIcon(item.kind)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className={`text-xs leading-snug ${item.read ? "font-semibold text-[#18191C]" : "font-bold text-[#18191C]"}`}>
                        {item.title}
                      </p>
                      {!item.read && (
                        <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#0A65CC]" aria-hidden="true" />
                      )}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-[#5E6670]">
                      {item.body}
                    </p>
                    <p className="mt-1 text-[10.5px] font-medium text-[#767F8C]">
                      {formatTimeAgo(item.created_at)}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="border-t border-[#E4E5E8] bg-[#F8FAFC] px-4 py-2.5 text-center">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-semibold text-[#0A65CC] hover:underline"
            >
              View all notifications →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
