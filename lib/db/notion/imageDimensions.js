/**
 * 服务端补全图片尺寸（宽高 / 宽高比）。
 *
 * Notion 只对「上传到 Notion 的图片」返回 format.block_aspect_ratio；
 * 外链图片（如自建图床）与页面封面只有 URL，没有尺寸。缺少尺寸会导致前端
 * 无法在图片加载前预留高度，从而产生 CLS。
 *
 * 这里通过带 Range 的 GET 仅读取图片头部若干字节解析宽高，带超时与内存缓存，
 * 失败时静默跳过（不影响页面渲染）。
 */

const HEAD_BYTES = 64 * 1024
// 跨网访问图床偶发慢/超时，放宽到 3.5s；失败只做短时负缓存，避免一次失败
// 把该实例后续所有 ISR 重生成都钉死在「无尺寸」状态（否则 CLS 修复会失效）
const TIMEOUT_MS = 3500
const NEGATIVE_TTL_MS = 30 * 1000
const sizeCache = new Map()

function parsePng(buf) {
  if (buf.length < 24) return null
  if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

function parseGif(buf) {
  if (buf.length < 10) return null
  if (buf[0] !== 0x47 || buf[1] !== 0x49 || buf[2] !== 0x46) return null
  return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) }
}

function parseJpeg(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null
  let offset = 2
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1
      continue
    }
    const marker = buf[offset + 1]
    // SOF0..SOF15（排除 DHT/JPG/DAC）
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return {
        height: buf.readUInt16BE(offset + 5),
        width: buf.readUInt16BE(offset + 7)
      }
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2
      continue
    }
    const segLength = buf.readUInt16BE(offset + 2)
    if (segLength < 2) return null
    offset += 2 + segLength
  }
  return null
}

function parseWebp(buf) {
  if (buf.length < 30) return null
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null
  const chunk = buf.toString('ascii', 12, 16)
  if (chunk === 'VP8X') {
    return {
      width: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
      height: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16))
    }
  }
  if (chunk === 'VP8 ') {
    return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff }
  }
  if (chunk === 'VP8L') {
    const bits = buf.readUInt32LE(21)
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
  }
  return null
}

export function parseImageSize(buf) {
  if (!buf || !buf.length) return null
  const size =
    parsePng(buf) || parseJpeg(buf) || parseWebp(buf) || parseGif(buf)
  if (!size || !size.width || !size.height) return null
  return size
}

async function readHead(url, referer) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        Range: `bytes=0-${HEAD_BYTES - 1}`,
        Accept: 'image/avif,image/webp,image/*,*/*;q=0.8',
        'User-Agent':
          'Mozilla/5.0 (compatible; NotionNextImageProbe/1.0)',
        // 部分图床开启 Referer 防盗链（拒绝空 Referer），需带站点自身 Referer
        ...(referer ? { Referer: referer } : {})
      }
    })
    if (!res.ok && res.status !== 206) return null
    if (!res.body?.getReader) {
      const buf = Buffer.from(await res.arrayBuffer())
      return buf.subarray(0, HEAD_BYTES)
    }
    const reader = res.body.getReader()
    const chunks = []
    let total = 0
    try {
      while (total < HEAD_BYTES) {
        const { done, value } = await reader.read()
        if (done) break
        const chunk = Buffer.from(value)
        chunks.push(chunk)
        total += chunk.length
        if (chunks.length > 1) {
          const merged = Buffer.concat(chunks)
          if (parseImageSize(merged)) return merged
        }
      }
    } finally {
      try {
        await reader.cancel()
      } catch (e) {}
    }
    return Buffer.concat(chunks).subarray(0, HEAD_BYTES)
  } catch (e) {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 获取远程图片宽高（带缓存与超时），失败返回 null
 */
export async function getRemoteImageSize(url, referer) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return null
  const cacheKey = `${url}\n${referer || ''}`
  const cached = sizeCache.get(cacheKey)
  if (cached && (cached.size || cached.expireAt > Date.now())) {
    return cached.size
  }
  const head = await readHead(url, referer)
  const size = head ? parseImageSize(head) : null
  if (size) {
    sizeCache.set(cacheKey, { size })
  } else {
    // 失败结果只缓存很短时间，让下一次 ISR 重生成有机会重试
    sizeCache.set(cacheKey, { size: null, expireAt: Date.now() + NEGATIVE_TTL_MS })
  }
  return size
}

function getBlockValue(item) {
  return item?.value || item
}

/**
 * 为文章补全封面图与正文外链图片的尺寸信息：
 * - post.pageCoverWidth / pageCoverHeight（供 LazyImage 预留比例）
 * - block.format.block_aspect_ratio（height / width，与 Notion 语义一致）
 */
export async function enrichPostImageDimensions(post, options = {}) {
  if (!post || typeof post !== 'object') return post
  const referer = options.referer || ''
  const tasks = []

  if (post.pageCover && !post.pageCoverWidth) {
    tasks.push(
      getRemoteImageSize(post.pageCover, referer).then(size => {
        if (size) {
          post.pageCoverWidth = size.width
          post.pageCoverHeight = size.height
        }
      })
    )
  }

  const blocks = post.blockMap?.block
  if (blocks) {
    Object.values(blocks).forEach(item => {
      const block = getBlockValue(item)
      if (!block || block.type !== 'image') return
      const format = block.format
      if (!format || Number(format.block_aspect_ratio) > 0) return
      const source =
        format.display_source || block.properties?.source?.[0]?.[0]
      if (!source) return
      tasks.push(
        getRemoteImageSize(source, referer).then(size => {
          if (size && size.width > 0 && size.height > 0) {
            format.block_aspect_ratio = size.height / size.width
          }
        })
      )
    })
  }

  if (tasks.length > 0) {
    try {
      await Promise.all(tasks)
    } catch (e) {
      // 尺寸补全失败不影响页面渲染
    }
  }
  return post
}
