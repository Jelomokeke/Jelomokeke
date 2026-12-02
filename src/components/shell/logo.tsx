export function KlasMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="10" fill="#0c1222" />
      <path d="M11 8v16M11 17.5 19.5 9M14.2 14.6 21 24" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <circle cx="23.2" cy="9.6" r="2.6" fill="#d4f65c" />
    </svg>
  );
}

export function KlasLogo({ size = 30 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <KlasMark size={size} />
      <span className="font-display text-[21px] font-bold tracking-tight text-ink">klas</span>
    </span>
  );
}
