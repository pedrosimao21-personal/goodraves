import JsonLd from '@/components/JsonLd'
import { SITE_URL } from '@/lib/site'

const SITE_NAME = 'Goodraves'
const LOGO_URL = `${SITE_URL}/icon-512.png`

const STRUCTURED_DATA = [
  { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, url: SITE_URL },
  { '@context': 'https://schema.org', '@type': 'Organization', name: SITE_NAME, url: SITE_URL, logo: LOGO_URL },
]

/** Tells Google the site's name and logo. */
export default function StructuredData() {
  return <JsonLd data={STRUCTURED_DATA} />
}
