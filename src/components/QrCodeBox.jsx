import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

export default function QrCodeBox({ value, size = 210, label = 'QR Code de acesso' }) {
  const [dataUrl, setDataUrl] = useState('')

  useEffect(() => {
    if (!value) return undefined
    let active = true

    QRCode.toDataURL(value, {
      width: size,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#1D1D1F',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url)
      })
      .catch((error) => {
        console.error('Erro ao gerar QR Code:', error)
      })

    return () => {
      active = false
    }
  }, [size, value])

  if (!value) return null

  return (
    <div className="inline-flex flex-col items-center rounded-2xl border border-black/[0.08] bg-white p-3.5 shadow-2xs">
      {dataUrl ? (
        <img
          src={dataUrl}
          alt={label}
          width={size}
          height={size}
          className="rounded-lg object-contain"
        />
      ) : (
        <div
          style={{ width: size, height: size }}
          className="flex items-center justify-center rounded-lg bg-[#F5F5F7] text-xs text-[#6E6E73]"
        >
          Gerando QR Code...
        </div>
      )}
    </div>
  )
}
