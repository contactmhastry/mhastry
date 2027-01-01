"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthContext";
import { AiWorkspaceTools } from "@/components/AiWorkspaceTools";
import {
  apiFetch,
  isRecruiterAccount,
  type AgentRunItem,
  type AICoverLetterItem,
  type AILearningItem,
  type AIMemoryItem,
  type AIPracticeTestItem,
  type JobItem,
  type ResumeItem,
} from "@/lib/api";

export type AiRouteTab =
  | "chat"
  | "resumes"
  | "cover-letters"
  | "exams"
  | "approvals"
  | "memory"
  | "learning";

type ToolTab = Exclude<AiRouteTab, "chat">;

const tools: { tab: ToolTab; label: string; candidateOnly: boolean }[] = [
  { tab: "resumes", label: "Resume Studio", candidateOnly: true },
  { tab: "cover-letters", label: "Cover Letters", candidateOnly: true },
  { tab: "exams", label: "Assessments", candidateOnly: true },
  { tab: "approvals", label: "Application Approvals", candidateOnly: true },
  { tab: "memory", label: "Saved Preferences", candidateOnly: false },
  { tab: "learning", label: "Study Plans", candidateOnly: false },
];

function LoadingWorkspace() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12" aria-busy="true">
      <div className="h-[480px] animate-pulse rounded-2xl bg-white" />
    </div>
  );
}

function ToolWorkspace({ activeTab }: { activeTab: ToolTab }) {
  const { user, loading: authLoading } = useAuth();
  const searchParams = useSearchParams();
  const isRecruiter = isRecruiterAccount(user);
  const activeTool = tools.find((tool) => tool.tab === activeTab)!;
  const allowed = !isRecruiter || !activeTool.candidateOnly;
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [resumes, setResumes] = useState<ResumeItem[]>([]);
  const [agentRuns, setAgentRuns] = useState<AgentRunItem[]>([]);
  const [memories, setMemories] = useState<AIMemoryItem[]>([]);
  const [learning, setLearning] = useState<AILearningItem[]>([]);
  const [tests, setTests] = useState<AIPracticeTestItem[]>([]);
  const [coverLetters, setCoverLetters] = useState<AICoverLetterItem[]>([]);
  const [selectedJobId, setSelectedJobId] = useState(
    searchParams.get("jobId") || ""
  );
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const loadWorkspaceData = useCallback(async () => {
    if (!user || !allowed) return;
    setLoading(true);
    try {
      // Fetch only data for the current tool; no chat or conversation requests.
      switch (activeTab) {
        case "resumes": {
          const [jobResult, resumeResult] = await Promise.all([
            apiFetch<{ items: JobItem[] }>("/jobs?limit=30", { skipAuth: true }),
            apiFetch<ResumeItem[]>("/resumes"),
          ]);
          setJobs(jobResult.items || []);
          setResumes(resumeResult || []);
          break;
        }
        case "cover-letters": {
          const [jobResult, letterResult] = await Promise.all([
            apiFetch<{ items: JobItem[] }>("/jobs?limit=30", { skipAuth: true }),
            apiFetch<AICoverLetterItem[]>("/ai/cover-letters"),
          ]);
          setJobs(jobResult.items || []);
          setCoverLetters(letterResult || []);
          break;
        }
        case "exams":
          setTests(await apiFetch<AIPracticeTestItem[]>("/ai/practice-tests"));
          break;
        case "approvals":
          setAgentRuns(await apiFetch<AgentRunItem[]>("/agent/runs"));
          break;
        case "memory":
          setMemories(await apiFetch<AIMemoryItem[]>("/ai/memory"));
          break;
        case "learning":
          setLearning(await apiFetch<AILearningItem[]>("/ai/learning"));
          break;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load workspace.");
    } finally {
      setLoading(false);
    }
  }, [activeTab, allowed, user]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        void loadWorkspaceData();

      }
    });
    return () => {
      cancelled = true;
    };

  }, [loadWorkspaceData]);

  if (authLoading) return <LoadingWorkspace />;

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <div className="rounded-2xl border border-[#E7E7F1] bg-white p-8">
          <h1 className="text-2xl font-bold text-[#121224]">{activeTool.label}</h1>
          <p className="mt-3 text-sm text-[#474D6A]">Sign in to access this tool.</p>
          <Link
            href={`/login?next=/ai/${activeTab}`}
            className="mt-6 inline-flex rounded-lg bg-[#0A65CC] px-6 py-3 text-sm font-bold text-white"
          >
            Sign in
          </Link>
        </div>
      </div>
    );
  }

  if (!allowed) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <h1 className="text-xl font-bold text-[#121224]">Recruiter workspace</h1>
        <p className="mt-3 text-sm text-[#474D6A]">This tool is available to candidate accounts.</p>
        <Link href="/recruiter/screening" className="mt-6 inline-flex rounded-lg bg-[#0A65CC] px-6 py-3 text-sm font-bold text-white">
          Open Talent Screening
        </Link>
      </div>
    );
  }

  return (
    <main className="min-h-[calc(100vh-72px)] bg-[#F7F8FA]">
      <header className="border-b border-[#E7E7F1] bg-white">
        <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-xl font-bold text-[#121224]">{activeTool.label}</h1>
            <Link href={isRecruiter ? "/recruiter" : "/dashboard"} className="text-sm font-semibold text-[#0A65CC] hover:underline">
              Back to dashboard
            </Link>
          </div>
          <nav aria-label="Workspace tools" className="mt-4 flex flex-wrap gap-2">
            {tools.filter((tool) => !isRecruiter || !tool.candidateOnly).map((tool) => (
              <Link
                key={tool.tab}
                href={`/ai/${tool.tab}`}
                aria-current={tool.tab === activeTab ? "page" : undefined}
                className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${tool.tab === activeTab ? "bg-[#0A65CC] text-white" : "text-[#474D6A] hover:bg-[#EEF4FF]"}`}
              >
                {tool.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6">
        {loading && <p role="status" className="mb-3 text-sm text-[#474D6A]">Loading workspace…</p>}
        {(error || notice) && (
          <div role={error ? "alert" : "status"} className={`mb-4 flex items-center justify-between gap-3 rounded-lg border p-3 text-sm ${error ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
            <span>{error || notice}</span>
            <button type="button" className="font-semibold" onClick={() => { setError(""); setNotice(""); }}>
              Dismiss
            </button>
          </div>
        )}
        <AiWorkspaceTools
          activeTab={activeTab}
          jobs={jobs}
          resumes={resumes}
          agentRuns={agentRuns}
          memories={memories}
          learning={learning}
          tests={tests}
          coverLetters={coverLetters}
          selectedJobId={selectedJobId}
          onSelectJobId={setSelectedJobId}
          onRefreshAll={loadWorkspaceData}
          onNotice={(message) => { setError(""); setNotice(message); }}
          onError={(message) => { setNotice(""); setError(message); }}
        />
      </div>
    </main>
  );
}

export default function UnifiedAiPage({ routeTab = "resumes" }: { routeTab?: AiRouteTab }) {
  // Keep legacy callers safe without ever mounting a chatbot.
  const activeTab: ToolTab = routeTab === "chat" ? "resumes" : routeTab;
  return (
    <Suspense fallback={<LoadingWorkspace />}>
      <ToolWorkspace key={activeTab} activeTab={activeTab} />
    </Suspense>
  );
}
