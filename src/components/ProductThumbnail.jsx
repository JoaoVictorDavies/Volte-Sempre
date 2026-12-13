import { useState } from 'react'
import BrandLogo from './BrandLogo'

export default function ProductThumbnail({
  src,
  alt = 'Produto',
  className = 'w-12 h-12 rounded-xl',
  logoClassName = 'w-7 h-7',
}) {
  const [failedSrc, setFailedSrc] = useState(null)
  const hasValidImage = Boolean(src && failedSrc !== src)

  return (
    <div
      className={`overflow-hidden border border-black/[0.06] bg-[#F5F5F7] flex items-center justify-center shrink-0 ${className}`}
    >
      {hasValidImage ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          onError={() => setFailedSrc(src)}
          className="w-full h-full object-cover"
        />
      ) : (
        <BrandLogo className={logoClassName} />
      )}
    </div>
  )
}
