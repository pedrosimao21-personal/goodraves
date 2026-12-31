import type { Metadata } from 'next'
import TopDjsClient from './TopDjsClient'

export const metadata: Metadata = {
  title: 'Top DJs · Rank the DJs you have seen · Goodraves',
  description: 'Your own DJ ranking, built from the sets you saw: how often you saw each DJ and how you rated them.',
  alternates: { canonical: '/top-djs' },
}

export default function TopDjsPage() {
  return <TopDjsClient />
}
