"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Eye, EyeOff, KeyRound, Mail, ShieldCheck } from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api";

type ResetStep = "email" | "code" | "password" | "done";

interface PasswordResetFlowProps {
  initialStep?: "email" | "code";
}

function PasswordResetFlowInner({ initialStep = "email" }: PasswordResetFlowProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const prefillEmail = searchParams.get("email") || "";

  const [step, setStep] = useState<ResetStep>(initialStep);
  const [email, setEmail] = useState(prefillEmail);
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  useEffect(() => {
    if (step !== "done") return;
    const timer = window.setTimeout(() => router.push("/login"), 1600);
    return () => window.clearTimeout(timer);
  }, [step, router]);

  async function requestCode(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError("Please enter your registered email address.");
      return;
    }
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const res = await apiFetch<{ message: string; development_code?: string | null }>(
        "/auth/forgot-password",
        {
          method: "POST",
          skipAuth: true,
          body: JSON.stringify({ email: cleanEmail }),
        }
      );
      setEmail(cleanEmail);
      setCode("");
      setCooldown(60);
      setStep("code");
      setNotice(
        res.development_code
          ? `Reset code sent. (Dev OTP: ${res.development_code})`
          : `If an account exists for ${cleanEmail}, we've sent a 6-digit reset code. Check your inbox and spam folder.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send reset code.");
    } finally {
      setLoading(false);
    }
  }

  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    const cleanCode = code.trim();
    if (!cleanEmail) {
      setError("Please enter your registered email address.");
      return;
    }
    if (cleanCode.length !== 6) {
      setError("Enter the 6-digit reset code sent to your email.");
      return;
    }
    setLoading(true);
    setError("");
    setNotice("");
    try {
      await apiFetch<{ valid: boolean; message: string }>("/auth/verify-reset-code", {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({ email: cleanEmail, code: cleanCode }),
      });
      setNotice("Code verified. Choose a strong new password below.");
      setStep("password");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid reset code. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function updatePassword(e: React.FormEvent) {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    const cleanCode = code.trim();
    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    setError("");
    setNotice("");
    try {
      await apiFetch<{ message: string }>("/auth/reset-password", {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({
          email: cleanEmail,
          code: cleanCode,
          new_password: newPassword,
        }),
      });
      setStep("done");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not reset password.";
      setError(msg);
      if (err instanceof ApiError && (err.status === 400 || err.status === 429)) {
        setCode("");
        setStep("code");
      }
    } finally {
      setLoading(false);
    }
  }

  const activeStepIndex = step === "email" ? 0 : step === "code" ? 1 : 2;
  const steps = ["Email", "Verify Code", "New Password"];

  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <div className="rounded-2xl border border-[#E4E5E8] bg-white p-8 shadow-sm">
        {/* Header */}
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#E7F0FA] text-[#0A65CC]">
            {step === "done" ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            ) : step === "password" ? (
              <KeyRound className="h-5 w-5" />
            ) : step === "code" ? (
              <ShieldCheck className="h-5 w-5" />
            ) : (
              <Mail className="h-5 w-5" />
            )}
          </span>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#18191C]">
              {step === "done"
                ? "Password updated"
                : step === "password"
                  ? "Set a new password"
                  : step === "code"
                    ? "Enter reset code"
                    : "Reset password"}
            </h1>
            <p className="mt-1 text-sm text-[#5E6670]">
              {step === "done"
                ? "Your password has been updated. Redirecting you to sign in…"
                : step === "password"
                  ? "Your code is verified. Enter your new password below."
                  : step === "code"
                    ? "Enter the 6-digit code from your email to unlock password reset."
                    : "We will send a one-time 6-digit reset code to your registered email address."}
            </p>
          </div>
        </div>

        {/* Step Indicator */}
        {step !== "done" && (
          <div className="mt-6 flex items-center gap-2">
            {steps.map((label, idx) => {
              const completed = idx < activeStepIndex;
              const current = idx === activeStepIndex;
              return (
                <div key={label} className="flex-1">
                  <div
                    className={`h-1.5 rounded-full transition-colors ${
                      completed || current ? "bg-[#0A65CC]" : "bg-[#E4E5E8]"
                    }`}
                  />
                  <p
                    className={`mt-1.5 text-[11px] font-semibold ${
                      current ? "text-[#0A65CC]" : completed ? "text-[#18191C]" : "text-[#9199A3]"
                    }`}
                  >
                    {idx + 1}. {label}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {/* Feedback Banners */}
        {notice && step !== "done" && (
          <div className="mt-5 flex items-start gap-2 rounded-lg border border-[#CFE0FF] bg-[#EEF4FF] px-3.5 py-2.5 text-xs font-medium text-[#0A65CC]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
        {error && (
          <div className="mt-5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
            {error}
          </div>
        )}

        {/* Step 1: Request Code */}
        {step === "email" && (
          <form onSubmit={requestCode} className="mt-6 space-y-4">
            <div>
              <label htmlFor="reset-email" className="block text-xs font-semibold text-[#18191C]">
                Registered Email
              </label>
              <input
                id="reset-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                suppressHydrationWarning
                className="mt-1.5 w-full rounded-lg border border-[#D1D5DB] bg-[#F8FAFC] px-4 py-2.5 text-sm text-[#18191C] outline-none transition focus:border-[#0A65CC] focus:bg-white focus:ring-2 focus:ring-[#0A65CC]/15"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              suppressHydrationWarning
              className="w-full rounded-lg bg-[#0A65CC] py-2.5 text-sm font-semibold text-white transition hover:bg-[#0852A6] disabled:opacity-60"
            >
              {loading ? "Sending code…" : "Send Reset Code"}
            </button>
            <button
              type="button"
              onClick={() => {
                setError("");
                setNotice("");
                setStep("code");
              }}
              suppressHydrationWarning
              className="block w-full text-center text-xs font-semibold text-[#0A65CC] hover:underline"
            >
              Already have a code? Enter it here →
            </button>
          </form>
        )}

        {/* Step 2: Verify 6-Digit Code */}
        {step === "code" && (
          <form onSubmit={verifyCode} className="mt-6 space-y-4">
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="verify-email" className="block text-xs font-semibold text-[#18191C]">
                  Email Address
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setError("");
                    setNotice("");
                    setStep("email");
                  }}
                  className="text-xs font-semibold text-[#0A65CC] hover:underline"
                >
                  Change email
                </button>
              </div>
              <input
                id="verify-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                suppressHydrationWarning
                className="mt-1.5 w-full rounded-lg border border-[#D1D5DB] bg-[#F8FAFC] px-4 py-2.5 text-sm text-[#18191C] outline-none transition focus:border-[#0A65CC] focus:bg-white focus:ring-2 focus:ring-[#0A65CC]/15"
              />
            </div>

            <div>
              <label htmlFor="reset-code" className="block text-xs font-semibold text-[#18191C]">
                6-Digit Reset Code
              </label>
              <input
                id="reset-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                required
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                suppressHydrationWarning
                className="mt-1.5 w-full rounded-lg border border-[#D1D5DB] bg-[#F8FAFC] px-4 py-3 text-center font-mono text-xl font-bold tracking-[0.4em] text-[#18191C] outline-none transition focus:border-[#0A65CC] focus:bg-white focus:ring-2 focus:ring-[#0A65CC]/15"
              />
            </div>

            <button
              type="submit"
              disabled={loading || code.length !== 6}
              suppressHydrationWarning
              className="w-full rounded-lg bg-[#0A65CC] py-2.5 text-sm font-semibold text-white transition hover:bg-[#0852A6] disabled:opacity-60"
            >
              {loading ? "Verifying…" : "Verify Code"}
            </button>

            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                disabled={loading || cooldown > 0}
                onClick={() => void requestCode()}
                suppressHydrationWarning
                className="font-semibold text-[#0A65CC] hover:underline disabled:cursor-not-allowed disabled:text-[#9199A3] disabled:no-underline"
              >
                {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend reset code"}
              </button>
              <Link href="/login" className="inline-flex items-center gap-1 font-medium text-[#5E6670] hover:text-[#18191C]">
                <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
              </Link>
            </div>
          </form>
        )}

        {/* Step 3: Set New Password (unlocked only after code is verified) */}
        {step === "password" && (
          <form onSubmit={updatePassword} className="mt-6 space-y-4">
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span className="truncate">Verified: {email}</span>
            </div>

            <div>
              <label htmlFor="new-password" className="block text-xs font-semibold text-[#18191C]">
                New Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="new-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  autoFocus
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  suppressHydrationWarning
                  className="w-full rounded-lg border border-[#D1D5DB] bg-[#F8FAFC] px-4 py-2.5 pr-10 text-sm text-[#18191C] outline-none transition focus:border-[#0A65CC] focus:bg-white focus:ring-2 focus:ring-[#0A65CC]/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-2 rounded-md p-1 text-[#5E6670] hover:bg-slate-200/60"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="confirm-password" className="block text-xs font-semibold text-[#18191C]">
                Confirm New Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="confirm-password"
                  type={showConfirm ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your new password"
                  suppressHydrationWarning
                  className="w-full rounded-lg border border-[#D1D5DB] bg-[#F8FAFC] px-4 py-2.5 pr-10 text-sm text-[#18191C] outline-none transition focus:border-[#0A65CC] focus:bg-white focus:ring-2 focus:ring-[#0A65CC]/15"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((v) => !v)}
                  aria-label={showConfirm ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-2 rounded-md p-1 text-[#5E6670] hover:bg-slate-200/60"
                >
                  {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {confirmPassword && newPassword !== confirmPassword && (
                <p className="mt-1 text-xs font-medium text-red-600">Passwords do not match.</p>
              )}
            </div>

            <button
              type="submit"
              disabled={loading || newPassword.length < 8 || newPassword !== confirmPassword}
              suppressHydrationWarning
              className="w-full rounded-lg bg-[#0A65CC] py-2.5 text-sm font-semibold text-white transition hover:bg-[#0852A6] disabled:opacity-60"
            >
              {loading ? "Updating password…" : "Update Password"}
            </button>
          </form>
        )}

        {/* Step 4: Done */}
        {step === "done" && (
          <div className="mt-6 space-y-4">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
              Password reset successfully. You can now sign in with your new password.
            </div>
            <Link
              href="/login"
              className="block w-full rounded-lg bg-[#0A65CC] py-2.5 text-center text-sm font-semibold text-white transition hover:bg-[#0852A6]"
            >
              Sign in now →
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

export function PasswordResetFlow({ initialStep = "email" }: PasswordResetFlowProps) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-md px-4 py-14">
          <div className="h-80 animate-pulse rounded-2xl border border-[#E4E5E8] bg-white" />
        </div>
      }
    >
      <PasswordResetFlowInner initialStep={initialStep} />
    </Suspense>
  );
}
