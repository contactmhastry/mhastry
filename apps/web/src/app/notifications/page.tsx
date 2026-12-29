"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  BriefcaseBusiness,
  Calendar,
  Check,
  CheckCheck,
  Info,
  Trash2,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/components/AuthContext";
import { useRealtimeTopics } from "@/lib/realtime";
import type { NotificationItem } from "@/components/NotificationBell";

type FilterKey = "all" | "unread" | "recruiter" | "interviews";

function kindMeta(kind: string) {
  const k = kind.toLowerCase();
  if (k.includes("interview")) {
    return {
      label: "Interview",
      icon: <Calendar className="h-4 w-4 text-[#0A65CC]" />,
      badge: "bg-[#E7F0FA] text-[#0A65CC]",
    };
  }
  if (k.includes("application") || k.includes("opportunity") || k.includes("recruiter")) {
    return {
      label: "Recruiter Update",
      icon: <BriefcaseBusiness className="h-4 w-4 text-[#0A65CC]" />,
      badge: "bg-[#E7F0FA] text-[#0A65CC]",
    };
  }
  return {
    label: "Notice",
    icon: <Info className="h-4 w-4 text-[#5E6670]" />,
    badge: "bg-[#F5F6F8] text-[#5E6670]",
  };
}

export default function NotificationsPage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const loadNotifications = useCallback(async () => {
    if (!user) return;
    setError("");
    try {
      const data = await apiFetch<NotificationItem[]>("/notifications");
      setItems(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load notifications.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    async function init() {
      try {
        const data = await apiFetch<NotificationItem[]>("/notifications");
        if (active) setItems(Array.isArray(data) ? data : []);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load notifications.");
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

  useRealtimeTopics(user ? [`user:${user.id}`] : [], () => {
    void loadNotifications();
  });

  const unreadCount = useMemo(() => items.filter((n) => !n.read).length, [items]);

  const filtered = useMemo(() => {
    return items.filter((n) => {
      const k = n.kind.toLowerCase();
      if (filter === "unread") return !n.read;
      if (filter === "recruiter") {
        return k.includes("application") || k.includes("opportunity") || k.includes("recruiter");
      }
      if (filter === "interviews") return k.includes("interview");
      return true;
    });
  }, [items, filter]);

  async function markAllRead() {
    setMarkingAll(true);
    try {
      await apiFetch("/notifications/read-all", { method: "POST" });
      setItems((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not mark all read.");
    } finally {
      setMarkingAll(false);
    }
  }

  async function markOneRead(item: NotificationItem) {
    setBusyId(item.id);
    try {
      await apiFetch(`/notifications/${item.id}/read`, { method: "POST" });
      setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, read: true } : n)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update notification.");
    } finally {
      setBusyId(null);
    }
  }

  async function removeOne(id: string) {
    setBusyId(id);
    try {
      await apiFetch(`/notifications/${id}`, { method: "DELETE" });
      setItems((prev) => prev.filter((n) => n.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete notification.");
    } finally {
      setBusyId(null);
    }
  }

  async function openNotification(item: NotificationItem) {
    if (!item.read) {
      setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, read: true } : n)));
      try {
        await apiFetch(`/notifications/${item.id}/read`, { method: "POST" });
      } catch {
        // ignore
      }
    }
    if (item.action_url && item.action_url.startsWith("/")) {
      router.push(item.action_url);
    }
  }

  if (authLoading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="h-64 animate-pulse rounded-lg border border-[#E4E5E8] bg-[#F5F6F8]" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-14 text-center">
        <div className="rounded-xl border border-[#E4E5E8] bg-white p-8">
          <Bell className="mx-auto h-10 w-10 text-[#0A65CC]" />
          <h1 className="mt-3 text-xl font-bold text-[#18191C]">Notifications</h1>
          <p className="mt-1.5 text-sm text-[#5E6670]">
            Sign in to view recruiter updates, application status changes, and interview alerts.
          </p>
          <Link
            href="/login?next=/notifications"
            className="mt-5 inline-flex items-center justify-center rounded-[6px] bg-[#0A65CC] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#0852A6]"
          >
            Sign in
          </Link>
        </div>
      </div>
    );
  }

  const tabs: Array<{ key: FilterKey; label: string }> = [
    { key: "all", label: `All (${items.length})` },
    { key: "unread", label: `Unread (${unreadCount})` },
    { key: "recruiter", label: "Recruiter Updates" },
    { key: "interviews", label: "Interviews" },
  ];

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E4E5E8] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#18191C]">Notifications</h1>
          <p className="mt-1 text-sm text-[#5E6670]">
            Updates from recruiters, application status changes, and scheduled interviews.
          </p>
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            disabled={markingAll}
            onClick={() => void markAllRead()}
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#CEE0F5] bg-[#E7F0FA] px-4 py-2 text-xs font-semibold text-[#0A65CC] transition hover:bg-[#D5E6FA] disabled:opacity-60"
          >
            <CheckCheck className="h-4 w-4" />
            Mark all as read
          </button>
        )}
      </div>

      {/* Filter Tabs */}
      <div className="mt-5 flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setFilter(t.key)}
            className={`rounded-[6px] border px-3.5 py-1.5 text-xs font-semibold transition ${
              filter === t.key
                ? "border-[#0A65CC] bg-[#0A65CC] text-white"
                : "border-[#E4E5E8] bg-white text-[#5E6670] hover:border-[#0A65CC] hover:text-[#18191C]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mt-4 rounded-[6px] border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}

      <div className="mt-5 overflow-hidden rounded-lg border border-[#E4E5E8] bg-white">
        {loading ? (
          <div className="space-y-3 p-5">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-16 animate-pulse rounded-lg bg-[#F5F6F8]" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Bell className="mx-auto h-9 w-9 text-[#94A3B8]" />
            <p className="mt-3 text-sm font-bold text-[#18191C]">
              {filter === "all" ? "No notifications yet" : "No notifications in this filter"}
            </p>
            <p className="mt-1 text-xs text-[#5E6670]">
              When a recruiter reviews your application, sends a message, or schedules an interview, it will show up here.
            </p>
            <Link
              href="/jobs"
              className="mt-5 inline-flex items-center justify-center rounded-[6px] bg-[#0A65CC] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0852A6]"
            >
              Browse Verified Jobs
            </Link>
          </div>
        ) : (
          <div className="divide-y divide-[#E4E5E8]">
            {filtered.map((item) => {
              const meta = kindMeta(item.kind);
              const busy = busyId === item.id;
              return (
                <div
                  key={item.id}
                  className={`flex flex-col gap-3 px-5 py-4 transition sm:flex-row sm:items-start sm:justify-between ${
                    item.read ? "bg-white" : "bg-[#F4F8FD]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void openNotification(item)}
                    className="flex min-w-0 flex-1 items-start gap-3.5 text-left"
                  >
                    <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E7F0FA]">
                      {meta.icon}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-[4px] px-2 py-0.5 text-[10px] font-bold uppercase ${meta.badge}`}>
                          {meta.label}
                        </span>
                        {!item.read && (
                          <span className="inline-flex items-center gap-1 rounded-[4px] bg-[#0A65CC] px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                            New
                          </span>
                        )}
                        <span className="text-[11px] text-[#767F8C]">
                          {new Date(item.created_at).toLocaleString("en-IN", {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-bold text-[#18191C]">{item.title}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-[#5E6670]">{item.body}</p>
                      {item.action_url && (
                        <p className="mt-1.5 text-xs font-semibold text-[#0A65CC]">
                          View details →
                        </p>
                      )}
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-1.5 pl-12 sm:pl-0">
                    {!item.read && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void markOneRead(item)}
                        aria-label="Mark as read"
                        title="Mark as read"
                        className="inline-flex items-center gap-1 rounded-[4px] border border-[#E4E5E8] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#474D6A] transition hover:border-[#0A65CC] hover:text-[#0A65CC] disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" /> Read
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void removeOne(item.id)}
                      aria-label="Delete notification"
                      title="Delete notification"
                      className="rounded-[4px] border border-[#E4E5E8] bg-white p-1.5 text-[#767F8C] transition hover:border-red-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
