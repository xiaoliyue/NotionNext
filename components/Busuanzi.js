import busuanzi from '@/lib/plugins/busuanzi'
import { useRouter } from 'next/router'
import { useGlobal } from '@/lib/global'
import { useEffect } from 'react'

let lastFetchedKey = ''

export default function Busuanzi () {
  const { theme } = useGlobal()
  const router = useRouter()

  useEffect(() => {
    if (!theme) return
    // 同一路由 + 主题只上报一次，避免首屏重复 POST 到统计端点
    const fetchIfNeeded = url => {
      const key = `${url}::${theme}`
      if (key === lastFetchedKey) return
      lastFetchedKey = key
      busuanzi.fetch()
    }

    fetchIfNeeded(router.asPath)

    const onRouteChangeComplete = url => fetchIfNeeded(url)
    router.events.on('routeChangeComplete', onRouteChangeComplete)
    return () => {
      router.events.off('routeChangeComplete', onRouteChangeComplete)
    }
  }, [theme, router.events])
  return null
}
