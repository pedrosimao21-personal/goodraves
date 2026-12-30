import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/lib/site'
import { STICKERS } from '@/lib/stickers'

const PRIVATE_PATHS = ['/api/', '/admin', '/dashboard', '/friends', '/following', '/profile', ...STICKERS.map(sticker => sticker.path)]

/**
 * Crawlers that fetch thousands of pages without sending visitors: SEO tools and
 * AI-training crawlers. Every page they open that isn't cached wakes the database
 * (Neon bills the time it stays awake). Search engines (Google, Bing, DuckDuckGo,
 * Apple) and the AI search and answer bots (OAI-SearchBot, ChatGPT-User,
 * PerplexityBot, Claude-SearchBot, Claude-User) are deliberately not listed, so the
 * site stays findable in both. robots.txt is a request; well-behaved bots honour it.
 */
const BLOCKED_CRAWLERS = [
  // SEO tools
  'AhrefsBot',
  'SemrushBot',
  'MJ12bot',
  'DotBot',
  'BLEXBot',
  'DataForSeoBot',
  'Barkrowler',
  'serpstatbot',
  'MegaIndex.ru',
  'Screaming Frog SEO Spider',
  // AI training
  'GPTBot',
  'ClaudeBot',
  'anthropic-ai',
  'CCBot',
  'Bytespider',
  'meta-externalagent',
  'Amazonbot',
  'cohere-training-data-crawler',
  'Diffbot',
  'ImagesiftBot',
  'Omgilibot',
  'AI2Bot',
]

/** Public pages are crawlable; personal and admin routes, and the stickers' QR links, are not. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: '*', allow: '/', disallow: PRIVATE_PATHS },
      { userAgent: BLOCKED_CRAWLERS, disallow: '/' },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  }
}
