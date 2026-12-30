import type { NextRequest } from 'next/server'
import { openStickerLink } from '@/lib/open-sticker-link'

/** The QR code on the "Lime headphones" sticker (src/lib/stickers.ts). */
export function GET(request: NextRequest) {
  return openStickerLink(request, 'lime-headphones')
}
