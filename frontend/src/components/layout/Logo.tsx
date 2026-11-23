export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <defs>
        <linearGradient id="pb-mark" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop stopColor="#7C5CFF" />
          <stop offset="0.6" stopColor="#A35BFF" />
          <stop offset="1" stopColor="#C26BFF" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#pb-mark)" />
      {/* three bars of a benchmark, rising */}
      <rect x="7.5" y="17" width="4" height="8" rx="1.5" fill="white" fillOpacity="0.55" />
      <rect x="14" y="12" width="4" height="13" rx="1.5" fill="white" fillOpacity="0.8" />
      <rect x="20.5" y="7" width="4" height="18" rx="1.5" fill="white" />
    </svg>
  );
}
