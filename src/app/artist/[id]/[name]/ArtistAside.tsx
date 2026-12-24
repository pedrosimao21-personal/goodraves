'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { getOrCreateArtistByName, type ArtistData } from '@/db/actions/artists'
import { useUserData } from '@/context/UserDataContext'
import { MAX_NOTES_LENGTH } from '@/lib/constants'
import { SimilarArtistCard } from './SimilarArtistCard'
import SectionHeading from './SectionHeading'
import styles from './ArtistBody.module.css'

const BIO_PREVIEW_PARAGRAPHS = 2
const NOTES_ROWS = 3

type CreatedArtist = { id: string; name: string }

function toArtistUrl(artist: CreatedArtist): string {
  return `/artist/${artist.id}/${encodeURIComponent(artist.name)}`
}

function About({ bio, source }: { bio: string; source: string | null }) {
  const [isExpanded, setIsExpanded] = useState(false)
  const paragraphs = bio.split('\n').filter(Boolean)
  const visible = isExpanded ? paragraphs : paragraphs.slice(0, BIO_PREVIEW_PARAGRAPHS)
  return (
    <section>
      <SectionHeading title="About" meta={source ?? undefined} size="sm" />
      <div className={styles.bio}>
        {visible.map((para, i) => <p key={i}>{para}</p>)}
      </div>
      {paragraphs.length > BIO_PREVIEW_PARAGRAPHS && (
        <button type="button" className={`mono ${styles.textButton}`} onClick={() => setIsExpanded(!isExpanded)}>
          {isExpanded ? 'Show less' : 'Read more'}
        </button>
      )}
    </section>
  )
}

interface ArtistAsideProps {
  artistId: string
  artist: ArtistData | null
  refreshing: boolean
  reportSent: boolean
  onReportWrongData: () => void
}

/** Right column on desktop: bio, your notes, similar artists, report link. Board: Artist. */
export default function ArtistAside({ artistId, artist, refreshing, reportSent, onReportWrongData }: ArtistAsideProps) {
  const router = useRouter()
  const { getNotes, setNotes } = useUserData()

  async function navigateToSimilar(name: string) {
    const result = await (getOrCreateArtistByName(name) as unknown as Promise<CreatedArtist>)
    router.push(toArtistUrl(result))
  }

  return (
    <aside className={styles.aside}>
      {artist?.bio && <About bio={artist.bio} source={artist.bioSource} />}

      <div>
        <label className={`mono ${styles.label}`} htmlFor="artist-notes">Your notes</label>
        <textarea
          id="artist-notes"
          className="form-input"
          placeholder="What do you want to remember about this artist?"
          value={getNotes(artistId)}
          onChange={(e) => setNotes(artistId, e.target.value)}
          rows={NOTES_ROWS}
          maxLength={MAX_NOTES_LENGTH}
        />
      </div>

      {(artist?.similarArtists?.length ?? 0) > 0 && (
        <section>
          <SectionHeading title="Similar artists" size="sm" />
          <div className={styles.similarGrid}>
            {artist!.similarArtists.map(a => (
              <SimilarArtistCard
                key={a.name}
                artistName={a.name}
                image={a.image}
                // Artists we already have are plain links (their ids come with the page);
                // one we don't is created only when someone clicks it.
                href={a.id ? toArtistUrl({ id: a.id, name: a.name }) : undefined}
                onClick={() => navigateToSimilar(a.name)}
              />
            ))}
          </div>
        </section>
      )}

      {artist && (
        <div className={styles.report}>
          {refreshing && <p className={`mono ${styles.muted}`}>Refreshing data…</p>}
          {reportSent ? (
            <p className={styles.muted}>Cache cleared, reloading fresh data.</p>
          ) : (
            <button type="button" className={`mono ${styles.textButton}`} onClick={onReportWrongData} disabled={refreshing}>
              Report wrong info
            </button>
          )}
        </div>
      )}
    </aside>
  )
}
