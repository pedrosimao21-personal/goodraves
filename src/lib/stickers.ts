/**
 * The printed stickers and the path each one's QR code opens. The paths are on paper:
 * never rename or remove one, or every sticker already handed out stops working.
 * `id` is what sticker_scans stores.
 */
export const STICKERS = [
  { id: 'sound-bars', label: 'Sound bars', path: '/rate' },
  { id: 'lime-headphones', label: 'Lime headphones', path: '/rave' },
] as const

export type StickerId = (typeof STICKERS)[number]['id']
