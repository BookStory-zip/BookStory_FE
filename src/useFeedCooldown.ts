import { useCallback, useEffect, useState } from 'react'
import { ApiError } from './lib/api'

export default function useFeedCooldown() {
  const [until, setUntil] = useState(0)
  useEffect(() => {
    if (!until) return
    const timer = window.setTimeout(() => setUntil(0), Math.max(0, until - Date.now()))
    return () => window.clearTimeout(timer)
  }, [until])
  const block = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.status === 429) {
      const seconds = error.retryAfter !== undefined && Number.isFinite(error.retryAfter) ? Math.max(1, error.retryAfter) : 60
      setUntil(Date.now() + seconds * 1000)
      return true
    }
    return false
  }, [])
  return { blocked: until !== 0, block }
}
