'use client'

import { useState } from 'react'
import NextImage, { type ImageProps } from 'next/image'
import { isMirroredImageUrl, mirroredImageLoader } from '@/lib/mirrored-image-loader'

/**
 * `next/image`, except that our own copies of artist photos and festival flyers skip Vercel's image
 * optimiser (see lib/mirrored-image-loader.ts). Every other image goes through the optimiser as with
 * `next/image`, but if the optimiser fails for it (its free monthly quota is used up and it answers
 * 402, or it cannot fetch the source) the original is loaded directly instead of showing a broken
 * image. Use this in place of `next/image`.
 */
export default function AppImage(props: ImageProps) {
  const [isOptimizerFailing, setIsOptimizerFailing] = useState(false)
  const { onError, unoptimized } = props

  if (typeof props.src === 'string' && isMirroredImageUrl(props.src)) {
    return <NextImage {...props} loader={mirroredImageLoader} />
  }

  return (
    <NextImage
      {...props}
      unoptimized={unoptimized || isOptimizerFailing}
      onError={(event) => {
        if (!unoptimized && !isOptimizerFailing) setIsOptimizerFailing(true)
        onError?.(event)
      }}
    />
  )
}
