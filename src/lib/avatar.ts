import { createAvatar } from '@dicebear/core'
import { lorelei, notionists, personas, shapes } from '@dicebear/collection'

/**
 * Le champ `profiles.avatar` encode le type d'avatar :
 *   ''                     → initiales sur la couleur du membre
 *   'img:<url publique>'   → photo importée (bucket Supabase « avatars »)
 *   'gen:<style>:<graine>' → avatar illustré généré localement (DiceBear)
 */
export const AVATAR_STYLES = {
  notionists: { label: 'Croquis', style: notionists },
  personas: { label: 'Personnages', style: personas },
  lorelei: { label: 'Portraits', style: lorelei },
  shapes: { label: 'Abstrait', style: shapes },
} as const
export type AvatarStyle = keyof typeof AVATAR_STYLES

const cache = new Map<string, string>()

export function generatedAvatar(style: AvatarStyle, seed: string): string {
  const key = style + ':' + seed
  let uri = cache.get(key)
  if (!uri) {
    const def = AVATAR_STYLES[style] || AVATAR_STYLES.notionists
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    uri = createAvatar(def.style as any, { seed, size: 128 }).toDataUri()
    cache.set(key, uri)
  }
  return uri
}

/** URL d'image à afficher pour un profil, ou null → initiales */
export function avatarSrc(avatar?: string | null): string | null {
  if (!avatar) return null
  if (avatar.startsWith('img:')) return avatar.slice(4)
  if (avatar.startsWith('gen:')) {
    const [, style, ...seed] = avatar.split(':')
    return generatedAvatar(style as AvatarStyle, seed.join(':'))
  }
  return null
}

/** Recadre en carré et réduit une photo côté navigateur avant envoi (≈ 30 Ko). */
export async function squarePhoto(file: File, size = 320): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size)
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image illisible'))), 'image/jpeg', 0.85))
}
