// og:image 同域代理：图床防盗链拦截空 Referer（如 resource.pyqxl.top 返回 403 referer forbidden），
// 导致 Google 图片爬虫与社交平台分享卡片无法读取封面。经此接口带 Referer 拉取原图并走 CDN 缓存。
const ALLOWED_HOSTS = new Set(['resource.pyqxl.top'])
const MAX_BYTES = 10 * 1024 * 1024

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    return res.status(405).json({ error: 'method not allowed' })
  }

  const target = String(req.query.url || '')
  let parsed
  try {
    parsed = new URL(target)
  } catch {
    return res.status(400).json({ error: 'invalid url' })
  }

  if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname)) {
    return res.status(403).json({ error: 'host not allowed' })
  }

  const proto = req.headers['x-forwarded-proto'] || 'https'
  const host = req.headers.host || 'blog.xlpyq.com'
  const referer = `${proto}://${host}/`

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const upstream = await fetch(parsed.toString(), {
      headers: { Referer: referer, 'User-Agent': 'Mozilla/5.0' },
      redirect: 'follow',
      signal: controller.signal
    })
    const contentType = upstream.headers.get('content-type') || ''
    if (!upstream.ok || !contentType.toLowerCase().startsWith('image/')) {
      res.setHeader('Cache-Control', 'no-store')
      return res
        .status(upstream.ok ? 502 : upstream.status)
        .json({ error: 'upstream image unavailable', status: upstream.status })
    }

    const buffer = Buffer.from(await upstream.arrayBuffer())
    if (buffer.length === 0 || buffer.length > MAX_BYTES) {
      res.setHeader('Cache-Control', 'no-store')
      return res.status(502).json({ error: 'image size out of range' })
    }

    res.setHeader('Content-Type', contentType)
    res.setHeader('Content-Length', String(buffer.length))
    res.setHeader(
      'Cache-Control',
      'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800'
    )
    res.setHeader('Access-Control-Allow-Origin', '*')
    if (req.method === 'HEAD') return res.status(200).end()
    return res.status(200).send(buffer)
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store')
    return res.status(502).json({ error: 'fetch failed' })
  } finally {
    clearTimeout(timer)
  }
}
