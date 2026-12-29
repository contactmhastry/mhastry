"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BriefcaseBusiness,
  Building2,
  MessageSquareText,
  Send,
  Trophy,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/components/AuthContext";
import { useRealtimeTopics } from "@/lib/realtime";

interface RecruiterMessageItem {
  id: string;
  kind: "job" | "opportunity" | "direct";
  title: string;
  company_name: string;
  sender_name: string;
  status?: string | null;
  message: string;
  created_at: string;
  action_url: string;
  conversation_id?: string | null;
}

interface DirectMessageRow {
  id: string;
  sender_id: string;
  sender_name: string;
  body: string;
  created_at: string;
}

type FilterKey = "all" | "job" | "opportunity" | "direct";

export default function MessagesPage() {
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState<RecruiterMessageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");

  // Direct message thread expansion + reply state
  const [openConvId, setOpenConvId] = useState<string | null>(null);
  const [threads, setThreads] = useState<Record<string, DirectMessageRow[]>>({});
  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({});
  const [sendingConvId, setSendingConvId] = useState<string | null>(null);

  const loadMessages = useCallback(async () => {
    if (!user) return;
    setError("");
    try {
      const data = await apiFetch<RecruiterMessageItem[]>("/recruiter-messages");
      setItems(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load recruiter messages.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    async function init() {
      try {
        const data = await apiFetch<RecruiterMessageItem[]>("/recruiter-messages");
        if (active) setItems(Array.isArray(data) ? data : []);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load recruiter messages.");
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
    void loadMessages();
  });

  async function toggleThread(convId: string) {
    if (openConvId === convId) {
      setOpenConvId(null);
      return;
    }
    setOpenConvId(convId);
    try {
      const msgs = await apiFetch<DirectMessageRow[]>(`/messages/conversations/${convId}`);
      setThreads((prev) => ({ ...prev, [convId]: msgs || [] }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load conversation.");
    }
  }

  async function sendReply(convId: string) {
    const body = (replyDraft[convId] || "").trim();
    if (!body) return;
    setSendingConvId(convId);
    setError("");
    try {
      const msg = await apiFetch<DirectMessageRow>(`/messages/conversations/${convId}`, {
        method: "POST",
        body: JSON.stringify({ body }),
      });
      setThreads((prev) => ({ ...prev, [convId]: [...(prev[convId] || []), msg] }));
      setReplyDraft((prev) => ({ ...prev, [convId]: "" }));
      void loadMessages();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send reply.");
    } finally {
      setSendingConvId(null);
    }
  }

  const filtered = useMemo(() => {
    if (filter === "all") return items;
    return items.filter((m) => m.kind === filter);
  }, [items, filter]);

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
          <MessageSquareText className="mx-auto h-10 w-10 text-[#0A65CC]" />
          <h1 className="mt-3 text-xl font-bold text-[#18191C]">Messages</h1>
          <p className="mt-1.5 text-sm text-[#5E6670]">
            Sign in to read messages, application replies, and feedback sent by recruiters.
          </p>
          <Link
            href="/login?next=/messages"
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
    { key: "job", label: "Job Replies" },
    { key: "opportunity", label: "Programs" },
    { key: "direct", label: "Direct Messages" },
  ];

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="border-b border-[#E4E5E8] pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-[#18191C]">Messages</h1>
        <p className="mt-1 text-sm text-[#5E6670]">
          Messages, interview notes, and application replies sent to you by recruiters.
        </p>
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

      <div className="mt-5 space-y-3.5">
        {loading ? (
          [1, 2, 3].map((n) => (
            <div key={n} className="h-28 animate-pulse rounded-lg border border-[#E4E5E8] bg-[#F5F6F8]" />
          ))
        ) : filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F5F6F8]/60 px-6 py-14 text-center">
            <MessageSquareText className="mx-auto h-9 w-9 text-[#94A3B8]" />
            <p className="mt-3 text-sm font-bold text-[#18191C]">
              No messages from recruiters yet
            </p>
            <p className="mt-1 text-xs text-[#5E6670]">
              When a recruiter replies to your application, shares feedback, or messages you directly, it will appear here.
            </p>
            <Link
              href="/jobs"
              className="mt-5 inline-flex items-center justify-center rounded-[6px] bg-[#0A65CC] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0852A6]"
            >
              Browse Verified Jobs
            </Link>
          </div>
        ) : (
          filtered.map((item) => {
            const Icon =
              item.kind === "opportunity"
                ? Trophy
                : item.kind === "direct"
                  ? MessageSquareText
                  : BriefcaseBusiness;
            const isThreadOpen = Boolean(item.conversation_id && openConvId === item.conversation_id);
            const threadMsgs = item.conversation_id ? threads[item.conversation_id] || [] : [];

            return (
              <article
                key={item.id}
                className="rounded-lg border border-[#E4E5E8] bg-white p-5 transition hover:border-[#CEE0F5]"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3.5">
                    <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#E7F0FA] text-[#0A65CC]">
                      <Icon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm font-bold text-[#18191C]">{item.title}</h2>
                        {item.status && (
                          <span className="rounded-[4px] bg-[#E7F0FA] px-2 py-0.5 text-[10px] font-bold uppercase text-[#0A65CC]">
                            {item.status.replace("_", " ")}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#767F8C]">
                        <Building2 className="h-3.5 w-3.5" />
                        <span className="font-medium text-[#474D6A]">{item.company_name}</span>
                        <span>·</span>
                        <span>From {item.sender_name}</span>
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] font-medium text-[#767F8C]">
                    {new Date(item.created_at).toLocaleString("en-IN", {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>

                <div className="mt-3 rounded-[6px] border border-[#E4E5E8] bg-[#F8FAFC] px-4 py-3 text-xs leading-relaxed text-[#334155]">
                  {item.message}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-3">
                  {item.conversation_id ? (
                    <button
                      type="button"
                      onClick={() => void toggleThread(item.conversation_id!)}
                      className="text-xs font-semibold text-[#0A65CC] hover:underline"
                    >
                      {isThreadOpen ? "Hide conversation" : "Reply to recruiter →"}
                    </button>
                  ) : (
                    <Link
                      href={item.action_url}
                      className="text-xs font-semibold text-[#0A65CC] hover:underline"
                    >
                      View application →
                    </Link>
                  )}
                </div>

                {isThreadOpen && item.conversation_id && (
                  <div className="mt-4 space-y-3 border-t border-[#E4E5E8] pt-4">
                    <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                      {threadMsgs.map((m) => {
                        const mine = m.sender_id === user.id;
                        return (
                          <div
                            key={m.id}
                            className={`rounded-lg px-3.5 py-2 text-xs ${
                              mine
                                ? "ml-auto max-w-[85%] bg-[#0A65CC] text-white"
                                : "mr-auto max-w-[85%] border border-[#E4E5E8] bg-[#F8FAFC] text-[#18191C]"
                            }`}
                          >
                            <p className={`text-[10px] font-semibold ${mine ? "text-blue-100" : "text-[#767F8C]"}`}>
                              {m.sender_name}
                            </p>
                            <p className="mt-0.5 leading-relaxed">{m.body}</p>
                          </div>
                        );
                      })}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void sendReply(item.conversation_id!);
                      }}
                      className="flex gap-2"
                    >
                      <input
                        value={replyDraft[item.conversation_id] ?? ""}
                        onChange={(e) =>
                          setReplyDraft((prev) => ({
                            ...prev,
                            [item.conversation_id!]: e.target.value,
                          }))
                        }
                        placeholder="Write a reply to the recruiter…"
                        className="flex-1 rounded-[6px] border border-[#D1D5DB] bg-white px-3.5 py-2 text-xs text-[#18191C] outline-none focus:border-[#0A65CC]"
                      />
                      <button
                        type="submit"
                        disabled={sendingConvId === item.conversation_id}
                        className="inline-flex items-center gap-1.5 rounded-[6px] bg-[#0A65CC] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0852A6] disabled:opacity-60"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Send
                      </button>
                    </form>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
