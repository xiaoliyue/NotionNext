import { useUser } from '@clerk/nextjs'
import { useEffect } from 'react'

/**
 * 仅在启用 Clerk（配置了 NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY）时按需加载。
 *
 * 单独拆成文件是为了让 @clerk/nextjs 只存在于动态 chunk 中：
 * lib/global.js 里静态 import { useUser } from '@clerk/nextjs' 会把整套
 * Clerk 运行时（约 150KB raw / 44KB gzip）打进 _app 首屏包，
 * 即使站点根本没启用 Clerk 也会随首屏下载解析。
 */
export default function ClerkUserBridge({ onChange }) {
  const { isLoaded, isSignedIn, user } = useUser()

  useEffect(() => {
    onChange({ isLoaded, isSignedIn, user })
  }, [isLoaded, isSignedIn, user, onChange])

  return null
}
