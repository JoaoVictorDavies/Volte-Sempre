import { motion } from 'framer-motion'

const SIZE_MAP = {
  xs: { box: 'h-6 w-6 rounded-lg', px: 24 },
  sm: { box: 'h-8 w-8 rounded-xl', px: 32 },
  md: { box: 'h-10 w-10 rounded-xl', px: 40 },
  lg: { box: 'h-12 w-12 rounded-2xl', px: 48 },
  xl: { box: 'h-16 w-16 rounded-[1.25rem]', px: 64 },
}

export function BentoCharacterSvg({
  mood = 'idle',
  animated = false,
  className = 'h-full w-full',
}) {
  const isWink = mood === 'wink'
  const isThinking = mood === 'thinking'
  const isFocus = mood === 'focus'
  const isHappy = mood === 'happy'

  const pupilOffsetX = isThinking ? 1.5 : isFocus ? 0.8 : 0
  const pupilOffsetY = isThinking ? -1.1 : 0.3

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Fundo amarelo quente do Bento */}
      <defs>
        <radialGradient id="bentoBgGlow" cx="50%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#FFE55C" />
          <stop offset="100%" stopColor="#F5C400" />
        </radialGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#bentoBgGlow)" />

      {/* Gola / camisa escura de gerente + broche Volte amarelo */}
      <path
        d="M11 64C12.5 52.5 21 47 32 47C43 47 51.5 52.5 53 64H11Z"
        fill="#1D1D1F"
      />
      <path d="M25 48L32 56L39 48" fill="#FFFFFF" fillOpacity="0.92" />
      <path d="M29 53L32 58L35 53" fill="#FFD60A" />
      <circle cx="42" cy="56.5" r="2.2" fill="#FFD60A" />

      {/* Pescoço */}
      <rect x="27" y="40" width="10" height="10" rx="4" fill="#E8B994" />

      {/* Orelhas */}
      <circle cx="17" cy="30" r="3.4" fill="#E8B994" />
      <circle cx="47" cy="30" r="3.4" fill="#E8B994" />

      {/* Cabeça + movimento sutil quando animado */}
      <motion.g
        animate={
          animated
            ? {
                rotate: isThinking ? [-1.5, 2, -1.5] : [0, -1.2, 1.2, 0],
                y: [0, -0.7, 0],
              }
            : undefined
        }
        transition={
          animated
            ? { duration: 3.2, repeat: Infinity, ease: 'easeInOut' }
            : undefined
        }
        style={{ originX: '32px', originY: '34px' }}
      >
        {/* Rosto */}
        <rect x="17.5" y="15" width="29" height="30" rx="13.5" fill="#F4C9A5" />

        {/* Cabelo penteado com mecha prateada de gerente experiente */}
        <path
          d="M16.5 24C16.5 14.5 23.5 9.5 32.5 9.5C41.5 9.5 47.8 15 47.5 24C45.2 20 40.5 18 33 18C26.5 18 20.5 19.5 16.5 24Z"
          fill="#262629"
        />
        {/* Mecha grisalha discreta na lateral direita */}
        <path
          d="M41.5 13.5C44.5 15.2 46.2 18.2 46.4 21.6C44.4 19.8 42.6 18.8 40.4 18.2C41.2 16.7 41.5 15 41.5 13.5Z"
          fill="#D4D4D8"
        />

        {/* Sobrancelhas expressivas */}
        <path
          d={isThinking ? 'M21 23.2Q24.5 20.8 28 22.8' : 'M21 23.5Q24.5 22 28 23.2'}
          stroke="#262629"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <path
          d={isWink || isHappy ? 'M36 22.6Q39.5 20.8 43 22.8' : 'M36 23.2Q39.5 22 43 23.5'}
          stroke="#262629"
          strokeWidth="1.9"
          strokeLinecap="round"
        />

        {/* Bochechas levemente coradas */}
        <ellipse cx="22.5" cy="34.5" rx="2.6" ry="1.4" fill="#E88D72" fillOpacity="0.35" />
        <ellipse cx="41.5" cy="34.5" rx="2.6" ry="1.4" fill="#E88D72" fillOpacity="0.35" />

        {/* Olhos */}
        <motion.g
          animate={
            animated && !isWink
              ? { scaleY: [1, 1, 0.12, 1, 1] }
              : undefined
          }
          transition={
            animated && !isWink
              ? { duration: 4.2, times: [0, 0.45, 0.48, 0.51, 1], repeat: Infinity }
              : undefined
          }
          style={{ originY: '29px' }}
        >
          {/* Olho esquerdo */}
          <circle cx="25" cy="29" r="2.5" fill="#FFFFFF" />
          <circle cx={25 + pupilOffsetX} cy={29 + pupilOffsetY} r="1.5" fill="#1D1D1F" />
          <circle cx={25.5 + pupilOffsetX} cy={28.2 + pupilOffsetY} r="0.55" fill="#FFFFFF" />

          {/* Olho direito (pisca em mood="wink") */}
          {isWink ? (
            <path
              d="M36.5 29.2Q39.2 26.8 41.8 29.2"
              stroke="#1D1D1F"
              strokeWidth="2"
              strokeLinecap="round"
            />
          ) : (
            <>
              <circle cx="39" cy="29" r="2.5" fill="#FFFFFF" />
              <circle cx={39 + pupilOffsetX} cy={29 + pupilOffsetY} r="1.5" fill="#1D1D1F" />
              <circle cx={39.5 + pupilOffsetX} cy={28.2 + pupilOffsetY} r="0.55" fill="#FFFFFF" />
            </>
          )}
        </motion.g>

        {/* Óculos característicos do Bento */}
        <rect
          x="19.5"
          y="24.5"
          width="10.8"
          height="9"
          rx="3"
          fill="#FFFFFF"
          fillOpacity="0.14"
          stroke="#1D1D1F"
          strokeWidth="2.1"
        />
        <rect
          x="33.7"
          y="24.5"
          width="10.8"
          height="9"
          rx="3"
          fill="#FFFFFF"
          fillOpacity="0.14"
          stroke="#1D1D1F"
          strokeWidth="2.1"
        />
        <path d="M30.3 28.8H33.7" stroke="#1D1D1F" strokeWidth="2.1" strokeLinecap="round" />
        {/* Brilho sutil na lente */}
        <path d="M21.5 26.5L23.5 28.5" stroke="#FFFFFF" strokeOpacity="0.6" strokeWidth="1.1" strokeLinecap="round" />
        <path d="M35.7 26.5L37.7 28.5" stroke="#FFFFFF" strokeOpacity="0.6" strokeWidth="1.1" strokeLinecap="round" />

        {/* Bigode/sorriso confiante de gerente veterano */}
        <path
          d={
            isHappy || isWink
              ? 'M26.5 37.2Q32 41.8 37.5 37.2'
              : isThinking
                ? 'M28.5 38.2Q32 39.2 35.8 37.6'
                : 'M27.2 37.8Q32 40.8 36.8 37.8'
          }
          stroke="#1D1D1F"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </motion.g>
    </svg>
  )
}

export function BentoAvatar({
  size = 'md',
  mood = 'idle',
  animated = false,
  className = '',
}) {
  const cfg = SIZE_MAP[size] || SIZE_MAP.md

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden bg-[#FFD60A] ring-1 ring-[#E6B800] shadow-2xs select-none ${cfg.box} ${className}`.trim()}
    >
      <BentoCharacterSvg mood={mood} animated={animated} className="h-full w-full" />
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
      className={`inline-flex items-center justify-center gap-2 rounded-xl bg-[#FFD60A] hover:bg-[#F5CA00] active:bg-[#E8BE00] text-[#17140A] border border-[#E6B800] font-bold tracking-tight transition-colors shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
        compact ? 'px-3 py-2 text-xs' : 'px-4 py-2.5 text-xs sm:text-sm'
      } ${className}`.trim()}
    >
      <BentoAvatar size="xs" mood="happy" className="ring-1 ring-[#17140A]/25" />
      <span>{label}</span>
    </button>
  )
}
