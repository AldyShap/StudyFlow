import { useCallback, useEffect, useState } from 'react'
import { getAnalytics } from './analyticsApi'

export function useAnalytics(filters) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const reload = useCallback(() => setReloadKey((value) => value + 1), [])
  const { days, start, end } = filters

  useEffect(() => {
    let active = true
    getAnalytics({ days, start, end }).then((result) => {
      if (active) {
        setData(result)
        setLoading(false)
        setError('')
      }
    }).catch((cause) => {
      if (active) {
        setError(cause.message || 'Не удалось загрузить аналитику.')
        setLoading(false)
      }
    })
    return () => { active = false }
  }, [days, start, end, reloadKey])

  return { data, loading, error, reload }
}
