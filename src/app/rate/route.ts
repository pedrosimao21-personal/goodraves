import type { NextRequest } from 'next/server'
import { openStickerLink } from '@/lib/open-sticker-link'

/** The QR code on the "Sound bars" sticker (src/lib/stickers.ts). */
export function GET(request: NextRequest) {
  return openStickerLink(request, 'sound-bars')
}
