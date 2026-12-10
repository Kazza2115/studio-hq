import { appUrl } from '../lib/url'
import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

export default function QR({ value, size = 220, dark = '#1d1b2f', light = '#ffffff' }: { value: string; size?: number; dark?: string; light?: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    QRCode.toDataURL(value, { width: size * 2, margin: 1, color: { dark, light }, errorCorrectionLevel: 'M' }).then(setSrc)
  }, [value, size, dark, light])
  return src ? <img src={src} width={size} height={size} alt="QR code pour badger" className="qr" /> : <div style={{ width: size, height: size }} />
}

export const badgeUrl = (token: string) => appUrl(`/badge?t=${token}`)
