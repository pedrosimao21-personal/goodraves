import Link from 'next/link'
import { fetchComingUpFestivals, fetchPlayingSoonArtists } from '@/db/actions/public-pages-core'
import { toIsoDate } from '@/lib/dates'
import { formatDateRange } from '@/lib/format-date'
import { artistPath, festivalPath } from '@/lib/public-paths'
import styles from './ComingUp.module.css'

const FESTIVAL_COUNT = 18
const ARTIST_COUNT = 30

/**
 * The best-known upcoming festivals and the DJs playing soon, as plain links in the page's HTML: a
 * way in for visitors without a search in mind, and how search engines reach these pages.
 */
export default async function ComingUp() {
  const today = toIsoDate(new Date())
  const [festivals, artists] = await Promise.all([
    fetchComingUpFestivals(today, FESTIVAL_COUNT),
    fetchPlayingSoonArtists(today, ARTIST_COUNT),
  ])

  return (
    <div className={styles.comingUp}>
      {festivals.length > 0 && (
        <section aria-labelledby="coming-up-title">
          <h2 id="coming-up-title" className={`display ${styles.title}`}>Coming up</h2>
          <ul className={styles.festivals}>
            {festivals.map((festival) => (
              <li key={festival.id}>
                <Link prefetch={false} href={festivalPath(festival.id)} className={styles.festival}>
                  <span className={`mono ${styles.meta}`}>{formatDateRange(festival.date, festival.endDate)}</span>
                  <span className={`display ${styles.name}`}>{festival.name}</span>
                  {festival.location && <span className={styles.place}>{festival.location}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {artists.length > 0 && (
        <section aria-labelledby="playing-soon-title">
          <h2 id="playing-soon-title" className={`display ${styles.title}`}>DJs playing soon</h2>
          <ul className={styles.artists}>
            {artists.map((artist) => (
              <li key={artist.id}>
                <Link prefetch={false} href={artistPath(artist.id, artist.name)} className="chip">{artist.name}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
