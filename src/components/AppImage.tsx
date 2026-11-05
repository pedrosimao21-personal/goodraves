'use client'

import NextImage, { type ImageProps } from 'next/image'
import { artistPhotoLoader, isArtistPhotoUrl } from '@/lib/artist-photo-loader'

/**
 * `next/image`, except that our own artist photo copies skip Vercel's image optimiser (see
 * lib/artist-photo-loader.ts). Every other image, such as festival flyers and other sites' photos,
 * goes through the optimiser exactly as with `next/image`. Use this in place of `next/image`.
 */
export default function AppImage(props: ImageProps) {
  const isOurPhoto = typeof props.src === 'string' && isArtistPhotoUrl(props.src)
  return <NextImage {...props} loader={isOurPhoto ? artistPhotoLoader : props.loader} />
}
