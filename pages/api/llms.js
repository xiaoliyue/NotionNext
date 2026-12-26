// 面向大模型与 AI 抓取器的站点索引（llms.txt 约定：https://llmstxt.org）
// 经 next.config.js 重写映射到 /llms.txt，与 RSS 路由做法一致
import BLOG from '@/blog.config'
import { siteConfig } from '@/lib/config'
import { fetchGlobalAllData } from '@/lib/db/SiteDataApi'
import {
  buildSitemapLoc,
  normalizeSitemapBaseUrl,
  normalizeSitemapLocale
} from '@/lib/sitemap-utils'
import { extractLangId, extractLangPrefix } from '@/lib/utils/pageId'

let cache = { body: '', updatedAt: 0 }
const CACHE_TTL_MS = 10 * 60 * 1000

const cleanLine = text =>
  String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .trim()

async function buildLlmsText() {
  const siteId = String(BLOG.NOTION_PAGE_ID || '').split(',')[0]
  const id = extractLangId(siteId)
  const locale = extractLangPrefix(siteId)
  const siteData = await fetchGlobalAllData({ pageId: id, from: 'llms.txt' })

  const link = siteConfig(
    'LINK',
    siteData?.siteInfo?.link,
    siteData?.NOTION_CONFIG
  )
  const baseUrl = normalizeSitemapBaseUrl(link)
  const normalizedLocale = normalizeSitemapLocale(locale)
  const title =
    cleanLine(siteData?.siteInfo?.title || siteConfig('TITLE')) || 'Blog'
  const description = cleanLine(
    siteData?.siteInfo?.description || siteConfig('DESCRIPTION')
  )

  const published = (siteData?.allPages || [])
    .filter(p => p?.status === BLOG.NOTION_PROPERTY_NAME.status_publish)
    .filter(p => {
      const slug = String(p.slug || '').trim()
      if (!slug || slug.startsWith('http')) return false
      if (slug.replace(/^\/+/, '').startsWith('#')) return false
      return true
    })

  const toItem = post => {
    const loc = buildSitemapLoc({
      baseUrl,
      locale: normalizedLocale,
      slug: post.slug
    })
    const name = cleanLine(post.title) || loc
    const summary = cleanLine(post.summary).slice(0, 120)
    const date = cleanLine(post.publishDay || post.lastEditedDay || '').slice(0, 10)
    const meta = [date, summary].filter(Boolean).join(' — ')
    return `- [${name}](${loc})${meta ? `: ${meta}` : ''}`
  }

  const pages = published.filter(p => p.type === 'Page')
  const posts = published.filter(p => p.type !== 'Page')

  const lines = [
    `# ${title}`,
    '',
    `> ${description || title}`,
    '',
    `- 站点地址: ${baseUrl}`,
    `- 语言: ${locale || 'zh-CN'}`,
    '- 内容形式: 技术文章与个人博客，全文无需 JavaScript 即可直接读取',
    '',
    '## 文章',
    ...posts.map(toItem),
    ''
  ]

  if (pages.length > 0) {
    lines.push('## 独立页面', ...pages.map(toItem), '')
  }

  return lines.join('\n')
}

export default async function handler(req, res) {
  try {
    if (!cache.body || Date.now() - cache.updatedAt > CACHE_TTL_MS) {
      cache = { body: await buildLlmsText(), updatedAt: Date.now() }
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.setHeader(
      'Cache-Control',
      'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400'
    )
    return res.status(200).send(cache.body)
  } catch (error) {
    res.setHeader('Cache-Control', 'no-store')
    return res.status(500).send('llms.txt temporarily unavailable')
  }
}
