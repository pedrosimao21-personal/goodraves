'use client'

import Image from '@/components/AppImage'
import { useState } from 'react'
import type { TopTrack } from '@/db/actions/artists'
import { formatPlaycount } from './format-counts'
import SectionHeading from './SectionHeading'
import styles from './ArtistMedia.module.css'

const RELEASE_IMAGE_SIZE = 240
const COLLAPSED_RELEASE_COUNT = 6

type SpotifyAlbum = { id: string; name: string; releaseDate: string; image: string | null; url: string | null; type: string }

/** Spotify's best-known tracks with their release year, or Last.fm's stored list with play counts. */
export function TopTracks({ tracks, source, artistName }: { tracks: TopTrack[]; source: string | null; artistName: string }) {
  return (
    <section>
      <SectionHeading title="Top tracks" meta={source ?? undefined} size="sm" />
      <ol className={styles.tracks} id="top-tracks-list">
        {tracks.map((track, i) => {
          const detail = track.year ?? formatPlaycount(track.playcount)
          const trackUrl = track.url || `https://open.spotify.com/search/${encodeURIComponent(`${artistName} ${track.name}`)}`
          return (
            <li key={track.name + i} className={styles.track}>
              <span className={`mono ${styles.trackNumber}`}>{i + 1}</span>
              <a href={trackUrl} target="_blank" rel="noreferrer" className={styles.trackName}>{track.name}</a>
              {detail && <span className={`mono ${styles.trackDetail}`}>{detail}</span>}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

export function Releases({ albums }: { albums: SpotifyAlbum[] }) {
  const [isExpanded, setIsExpanded] = useState(false)
  const visible = isExpanded ? albums : albums.slice(0, COLLAPSED_RELEASE_COUNT)
  return (
    <section>
      <SectionHeading title="Releases" meta="Spotify" size="sm" />
      <div className={styles.releases}>
        {visible.map((album) => (
          <a key={album.id} href={album.url ?? '#'} target="_blank" rel="noreferrer" className={styles.release}>
            <span className={styles.releaseCover}>
              {album.image && (
                <Image src={album.image} alt="" width={RELEASE_IMAGE_SIZE} height={RELEASE_IMAGE_SIZE} quality={85} sizes="(max-width: 640px) 45vw, 160px" />
              )}
            </span>
            <span className={styles.releaseName} title={album.name}>{album.name}</span>
            <span className={`mono ${styles.releaseMeta}`}>
              {album.type}{album.releaseDate ? ` · ${new Date(album.releaseDate).getFullYear()}` : ''}
            </span>
          </a>
        ))}
      </div>
      {albums.length > COLLAPSED_RELEASE_COUNT && (
        <button type="button" className={`mono ${styles.showAll}`} onClick={() => setIsExpanded(!isExpanded)}>
          {isExpanded ? 'Show fewer' : `Show all ${albums.length}`}
        </button>
      )}
    </section>
  )
}
