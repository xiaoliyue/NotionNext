// 面向大模型与 AI 抓取器的站点索引（llms.txt 约定：https://llmstxt.org）
// 输出精简的 Markdown 站点说明与文章清单，帮助 LLM 低成本发现内容并跳转到完整页面
import BLOG from '@/blog.config'
import { siteConfig } from '@/lib/config'
import { fetchGlobalAllData } from '@/lib/db/SiteDataApi'
import {
  buildSitemapLoc,
  normalizeSitemapBaseUrl,
  normalizeSitemapLocale
} from '@/lib/sitemap-utils'
import { extractLangId, extractLangPrefix } from '@/lib/utils/pageId'

const cleanLine = text =>
  String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .trim()

export const getServerSideProps = async ctx => {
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
  const title = cleanLine(siteData?.siteInfo?.title || siteConfig('TITLE')) || 'Blog'
  const description = cleanLine(siteData?.siteInfo?.description || siteConfig('DESCRIPTION'))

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
    `- 内容形式: 技术文章与个人博客，全文无需 JavaScript 即可直接读取`,
    '',
    '## 文章',
    ...posts.map(toItem),
    ''
  ]

  if (pages.length > 0) {
    lines.push('## 独立页面', ...pages.map(toItem), '')
  }

  ctx.res.setHeader('Content-Type', 'text/plain; charset=utf-8')
  ctx.res.setHeader(
    'Cache-Control',
    'public, max-age=3600, stale-while-revalidate=86400'
  )
  ctx.res.status(200).send(lines.join('\n'))

  return { props: {} }
}

export default function LlmsTxt() {
  return null
}
