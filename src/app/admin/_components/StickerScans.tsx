import type { StickerScanSummary } from '@/db/actions/sticker-scans-core'
import { formatDate } from '@/lib/format-date'
import styles from './Admin.module.css'

type Props = { scans: StickerScanSummary; recentDays: number }

/** QR scans per printed sticker: all time, recently, and day by day. */
export default function StickerScans({ scans, recentDays }: Props) {
  const { totals, days } = scans
  return (
    <section className={`${styles.section} ${styles.festivals}`}>
      <h2 className={`display ${styles.sectionTitle}`}>Sticker scans</h2>
      <p className={styles.muted}>
        How often each sticker&apos;s QR code was opened. Scans, not people: someone who scans twice counts twice.
      </p>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Day</th>
              {totals.map(sticker => <th key={sticker.id}>{sticker.label} · {sticker.path}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>All time</td>
              {totals.map(sticker => <td key={sticker.id} className={styles.numeric}>{sticker.total}</td>)}
            </tr>
            <tr>
              <td>Last {recentDays} days</td>
              {totals.map(sticker => <td key={sticker.id} className={styles.numeric}>{sticker.recent}</td>)}
            </tr>
            {days.map(day => (
              <tr key={day.date}>
                <td>{formatDate(day.date)}</td>
                {day.counts.map((count, index) => <td key={totals[index].id} className={styles.numeric}>{count}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
