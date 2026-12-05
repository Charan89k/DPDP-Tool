import React from "react";

interface BrandMarkProps {
  variant?: "dark" | "light";
  size?: "sm" | "md" | "lg";
  className?: string;
  showTagline?: boolean;
}

const SIZES = {
  sm: { mark: "h-7 w-auto", word: "text-lg", tag: "text-[9px]" },
  md: { mark: "h-9 w-auto", word: "text-2xl", tag: "text-[10px]" },
  lg: { mark: "h-11 w-auto", word: "text-3xl", tag: "text-[11px]" },
};

/**
 * CloudE5 brand mark: the company logo's cloud-and-cube emblem (public/cloude5-emblem.png) and the
 * CloudE5 wordmark. On dark (navy) backgrounds the emblem sits on a white tile so the grey cloud stays
 * visible. The same emblem is the browser icon (app/icon.png).
 */
export function BrandMark({
  variant = "light",
  size = "md",
  className = "",
  showTagline = false,
}: BrandMarkProps) {
  const isDark = variant === "dark";
  const s = SIZES[size];

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- small static logo, no optimisation needed */}
      <img
        src="/cloude5-emblem.png"
        alt=""
        aria-hidden="true"
        className={`${s.mark} flex-shrink-0 object-contain ${isDark ? "rounded-lg bg-white p-1" : ""}`}
      />
      <span className="flex flex-col leading-none">
        <span
          className={`${s.word} font-bold tracking-tight ${isDark ? "text-white" : "text-[#0B192C]"}`}
          aria-label="CloudE5"
        >
          Cloud<span className="text-[#3B82F6]">E5</span>
        </span>
        {showTagline && (
          <span
            className={`${s.tag} mt-1 font-semibold uppercase tracking-[0.18em] ${
              isDark ? "text-slate-400" : "text-slate-500"
            }`}
          >
            DPDP Compliance
          </span>
        )}
      </span>
    </div>
  );
}
