// The Vibe Todos mark (same as the app icon): blue tile, two eyes, a tick for a smile.
export default function AppLogo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" className="app-logo">
      <defs>
        <linearGradient id="app-logo-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2563eb" />
          <stop offset="1" stopColor="#0ea5e9" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="114" fill="url(#app-logo-g)" />
      <rect x="154" y="96" width="68" height="114" rx="34" fill="#fff" />
      <rect x="290" y="96" width="68" height="114" rx="34" fill="#fff" />
      <polyline points="178,342 228,392 334,288" fill="none" stroke="#fff" strokeWidth="37" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
