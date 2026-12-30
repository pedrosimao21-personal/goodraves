import { after, NextRequest, NextResponse } from 'next/server'
import { recordStickerScan } from '@/db/actions/sticker-scans-core'
import { isPersonVisit } from './is-person-visit'
import type { StickerId } from './stickers'

/**
 * Answers a sticker's QR link: straight on to the home page, with the scan counted after
 * the response is sent, so a slow or failing database never holds up or breaks a sticker.
 * The redirect is temporary and not stored, or repeat scans would never reach us.
 */
export function openStickerLink(request: NextRequest, stickerId: StickerId): NextResponse {
  if (isPersonVisit(request)) after(() => recordStickerScan(stickerId))

  const response = NextResponse.redirect(new URL('/', request.url))
  response.headers.set('Cache-Control', 'no-store')
  return response
}
