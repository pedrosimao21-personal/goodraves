import type { Metadata } from 'next'
import { Suspense } from 'react'
import ComingUp from '@/components/discover/ComingUp'
import SearchFallback from '@/components/discover/SearchFallback'
import SearchSection from '@/components/discover/SearchSection'
import styles from '@/components/discover/ComingUp.module.css'

// The coming-up links change with the daily imports.
export const revalidate = 86400

export const metadata: Metadata = {
  title: 'Goodraves · Find raves and festivals, rate the DJs you saw',
  description:
    'Look up techno, house and trance festivals, raves and club nights: lineups, set times and who is playing. Keep track of where you went and rate every set.',
  alternates: { canonical: '/' },
}

export default function Home() {
  return (
    <div className="page">
      <div className={`container ${styles.discover}`}>
        <Suspense fallback={<SearchFallback />}>
          <SearchSection />
        </Suspense>
        <ComingUp />
      </div>
    </div>
  )
}
