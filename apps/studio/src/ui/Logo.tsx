/** The mark: a product on an infinity cove, seen from the side. */
export function Mark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M2.5 3v9.5a8 8 0 0 0 8 8h11" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      <rect x="10.5" y="4" width="8.5" height="12" rx="2.4" fill="currentColor" />
    </svg>
  )
}
