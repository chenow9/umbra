import { useId } from "react";

/** Theme-aware Umbra eclipse emblem backed by CSS palette tokens. */
export function EclipseMark({ className, size = 29 }: { className?: string; size?: number }) {
  const clipId = useId();
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="16" cy="16" r="15" />
        </clipPath>
      </defs>
      <g transform="rotate(-30 16 16)">
        <circle cx="16" cy="16" r="15" fill="var(--eclipse-fill)" />
        <ellipse
          cx="28"
          cy="16"
          rx="14.5"
          ry="15"
          fill="var(--eclipse-shadow)"
          clipPath={`url(#${clipId})`}
        />
        <circle
          cx="16"
          cy="16"
          r="15"
          fill="none"
          stroke="var(--eclipse-fill)"
          strokeWidth="1"
        />
      </g>
    </svg>
  );
}
