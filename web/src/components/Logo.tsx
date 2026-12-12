// Three tickets on the rail; the middle one, the long pole, printed red.
export function Logo() {
  return (
    <svg width="26" height="22" viewBox="0 0 26 22" aria-hidden="true">
      <rect x="1" y="2" width="12" height="4" rx="1" fill="var(--rail-ink)" />
      <rect x="5" y="9" width="20" height="4" rx="1" fill="var(--red)" />
      <rect x="1" y="16" width="8" height="4" rx="1" fill="var(--rail-ink)" />
    </svg>
  )
}
