import { siteConfig } from '@/lib/config'
import Head from 'next/head'

const getOrigin = url => {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return null
  try {
    return new URL(url).origin
  } catch (e) {
    return null
  }
}

/**
 * 收集文章封面与正文图片的远程域名，提前 preconnect。
 *
 * 正文图片是懒加载的，若不提前建连，图片进入视口时才从零开始
 * DNS → TCP → TLS；在 4G/弱网下这一套握手经常要 1s 以上，
 * 表现为「文字早就出来了，图片要等好几秒」。
 * 提前在 <head> 声明 preconnect，可与首屏 JS/CSS 并行完成握手。
 *
 * 注意：这里不能带 crossOrigin，普通 <img> 用的是非 CORS 连接，
 * 带 crossOrigin 的预连接无法被复用。
 */
export default function ImageHostPreconnect({ post, max = 4 }) {
  if (!post) return null

  const siteOrigin = getOrigin(siteConfig('LINK'))
  const hosts = []
  const push = url => {
    const origin = getOrigin(url)
    if (!origin || origin === siteOrigin) return
    if (hosts.includes(origin)) return
    if (hosts.length < max) hosts.push(origin)
  }

  push(post.pageCover)

  const blocks = post.blockMap?.block
  if (blocks) {
    for (const item of Object.values(blocks)) {
      const block = item?.value || item
      if (!block || block.type !== 'image') continue
      const source =
        block.format?.display_source || block.properties?.source?.[0]?.[0]
      push(source)
      if (hosts.length >= max) break
    }
  }

  if (hosts.length === 0) return null

  return (
    <Head>
      {hosts.map(origin => (
        <link key={origin} rel='preconnect' href={origin} />
      ))}
    </Head>
  )
}
