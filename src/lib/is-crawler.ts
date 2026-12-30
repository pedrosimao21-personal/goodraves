// Googlebot, Bingbot, Applebot, DuckDuckBot, PerplexityBot, Slurp, …: the names crawlers
// that run JavaScript put in their user agent.
const CRAWLER_USER_AGENT = /bot\b|bot\/|crawler|spider|slurp|mediapartners|lighthouse/i

export function isCrawlerUserAgent(userAgent: string): boolean {
  return CRAWLER_USER_AGENT.test(userAgent)
}

/**
 * True in a browser that identifies as a crawler. Pages use it to skip background
 * refreshes (external data, image lookups) a crawler doesn't need: it gets the
 * cached page as is, and its visit doesn't wake the database.
 */
export function isCrawler(): boolean {
  return typeof navigator !== 'undefined' && isCrawlerUserAgent(navigator.userAgent)
}
