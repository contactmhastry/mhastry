import Link from "next/link";

export function BrandLogo({
  href = "/",
  compact = false,
  onDark = false,
  className = "",
}: {
  href?: string;
  compact?: boolean;
  onDark?: boolean;
  className?: string;
}) {
  const image = (
    <div
      className={`inline-flex shrink-0 items-center ${
        onDark ? "rounded-xl bg-white px-3.5 py-2 shadow-md shadow-[#061A48]/20" : "bg-transparent"
      } ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/mhastry-logo.svg"
        alt="MHAstry™ — The Future of Career Connections."
        width={928}
        height={252}
        decoding="sync"
        fetchPriority="high"
        className={
          compact
            ? "h-8 w-auto max-w-[165px] object-contain sm:h-9 sm:max-w-[185px]"
            : "h-9 w-auto max-w-[175px] object-contain sm:h-10 sm:max-w-[200px]"
        }
      />
    </div>
  );

  if (!href) return image;
  return (
    <Link
      href={href}
      className="inline-flex shrink-0 items-center rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#075BCC]"
    >
      {image}
    </Link>
  );
}
