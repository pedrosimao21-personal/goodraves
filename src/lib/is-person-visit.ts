import { isCrawlerUserAgent } from './is-crawler'

// Every phone and desktop browser starts its user agent with this. Scripts and most
// link-preview fetchers (WhatsApp, facebookexternalhit, curl) don't.
const BROWSER_USER_AGENT_PREFIX = 'Mozilla/'

/** True when a request looks like someone opening the page, not a crawler, link preview or uptime check. */
export function isPersonVisit(request: Request): boolean {
  if (request.method !== 'GET') return false
  const userAgent = request.headers.get('user-agent') ?? ''
  return userAgent.startsWith(BROWSER_USER_AGENT_PREFIX) && !isCrawlerUserAgent(userAgent)
}
