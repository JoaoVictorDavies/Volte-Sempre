export function VolteText({ variant = 'light', className = '' }) {
  const accentClass = variant === 'dark'
    ? 'text-[#ffd60a] font-extrabold'
    : 'text-[#9B7413] font-extrabold'
  return <span className={`${accentClass} ${className}`.trim()}>Volte</span>
}

export default function BrandWordmark({ variant = 'light', className = '' }) {
  const suffixClass = variant === 'dark' ? 'text-white/95' : 'text-[#1D1D1F]'
  return (
    <span className={`inline-flex items-baseline tracking-tight ${className}`.trim()}>
      <VolteText variant={variant} />
      <span className={`font-semibold ${suffixClass}`}>!Sempre</span>
    </span>
  )
}
