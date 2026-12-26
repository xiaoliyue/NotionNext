import fs from 'fs'

export function generateRobotsTxt(props) {
  const { siteInfo, NOTION_CONFIG } = props || {}
  const LINK = String(
    process.env.NEXT_PUBLIC_LINK ||
      NOTION_CONFIG?.LINK ||
      siteInfo?.link ||
      'https://tangly1024.com'
  ).replace(/\/+$/, '')
  const content = [
    '# *',
    'User-agent: *',
    'Allow: /',
    // 封面分享图代理用于 og:image，需对遵守 robots 的图片与 AI 爬虫放行
    'Allow: /api/og-image',
    'Disallow: /*?theme=*',
    'Disallow: /api/',
    `# LLM site index: ${LINK}/llms.txt`,
    '',
    `# Host`,
    `Host: ${LINK}`,
    '',
    `# Sitemaps`,
    `Sitemap: ${LINK}/sitemap.xml`,
    ''
  ].join('\n')
  try {
    fs.mkdirSync('./public', { recursive: true })
    fs.writeFileSync('./public/robots.txt', content)
  } catch (error) {
    // 在vercel运行环境是只读的，这里会报错；
    // 但在vercel编译阶段、或VPS等其他平台这行代码会成功执行
  }
}
