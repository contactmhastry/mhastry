"use client";

import { useState } from "react";
import { resolveAssetUrl } from "@/lib/api";

interface CompanyLogoProps {
  name?: string | null;
  logoUrl?: string | null;
  size?: "sm" | "md" | "lg";
  badgeBg?: string;
  badgeColor?: string;
  bordered?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CompanyLogoProps["size"]>, string> = {
  sm: "h-10 w-10 text-sm",
  md: "h-11 w-11 text-base",
  lg: "h-12 w-12 text-lg",
};

export function CompanyLogo({
  name,
  logoUrl,
  size = "md",
  badgeBg = "#E7F0FA",
  badgeColor = "#0A65CC",
  bordered = false,
  className = "",
}: CompanyLogoProps) {
  const resolved = resolveAssetUrl(logoUrl);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const showImage = Boolean(resolved && failedSrc !== resolved);
  const sizeClass = SIZE_CLASSES[size];
  const initial = (name || "M").trim()[0]?.toUpperCase() || "M";

  if (showImage && resolved) {
    return (
      <div
        className={`flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#E4E5E8] bg-white p-1 ${sizeClass} ${className}`}
      >
        <img
          src={resolved}
          alt={`${name || "Company"} logo`}
          onError={() => setFailedSrc(resolved)}
          className="h-full w-full object-contain"
          loading="lazy"
        />
      </div>
    );
  }

  return (
    <div
      style={{ backgroundColor: badgeBg, color: badgeColor }}
      className={`flex shrink-0 items-center justify-center rounded-lg font-extrabold ${
        bordered ? "border border-[#E4E5E8]" : ""
      } ${sizeClass} ${className}`}
    >
      {initial}
    </div>
  );
}
