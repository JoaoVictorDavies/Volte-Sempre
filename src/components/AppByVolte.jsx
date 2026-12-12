import { VolteText } from './BrandWordmark'

export default function AppByVolte({ dark = false }) {
  return (
    <span className={`inline-flex items-center gap-2 text-xs tracking-wide ${dark ? 'text-white/55' : 'text-black/45'}`}>
      <svg viewBox="0 0 512 512" aria-hidden="true" className="h-5 w-5">
        <rect x="36" y="36" width="440" height="440" rx="110" fill="#3b4e32" />
        <path
          d="M140 180 L256 350 L372 180"
          stroke="#d59a30"
          strokeWidth="34"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>
      <span>
        App By <VolteText variant={dark ? 'dark' : 'light'} />
      </span>
    </span>
  )
}
