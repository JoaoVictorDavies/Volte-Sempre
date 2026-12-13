export function BentoAvatar({ size = 'md', className = '' }) {
  const sizeClass = {
    xs: 'h-5 w-5 text-[10px] rounded-md',
    sm: 'h-7 w-7 text-xs rounded-lg',
    md: 'h-9 w-9 text-sm rounded-xl',
    lg: 'h-11 w-11 text-base rounded-2xl',
  }[size] || 'h-9 w-9 text-sm rounded-xl'

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center bg-[#FFD60A] text-[#17140A] font-black tracking-tighter ring-1 ring-[#E6B800] shadow-2xs select-none ${sizeClass} ${className}`.trim()}
    >
      B
    </span>
  )
}

export function BentoBadge({ children = 'Pede para o Bento', dark = false, className = '' }) {
  const styleClass = dark
    ? 'bg-[#FFD60A]/15 text-[#FFD60A] border-[#FFD60A]/30'
    : 'bg-[#FFF8D6] text-[#7A5D00] border-[#F4D03F]'

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-tight ${styleClass} ${className}`.trim()}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-[#D9A700]" />
      {children}
    </span>
  )
}

export function BentoButton({
  onClick,
  label = 'Pede para o Bento',
  compact = false,
  disabled = false,
  className = '',
  type = 'button',
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 rounded-xl bg-[#FFD60A] hover:bg-[#F5CA00] active:bg-[#E8BE00] text-[#17140A] border border-[#E6B800] font-bold tracking-tight transition-colors shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed ${
        compact ? 'px-3 py-2 text-xs' : 'px-4 py-2.5 text-xs sm:text-sm'
      } ${className}`.trim()}
    >
      <BentoAvatar size="xs" className="ring-0 bg-[#17140A] text-[#FFD60A]" />
      <span>{label}</span>
    </button>
  )
}
