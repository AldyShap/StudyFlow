import { useCallback, useEffect, useState } from 'react'
import { getApiErrorMessage } from '../../lib/api/errors'
import { getDashboardOverview } from './dashboardApi'

export function useDashboard(monthPeriod) {
  const [data, setData] = useState(null)
  const [loadState, setLoadState] = useState('loading')
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true
    getDashboardOverview(monthPeriod).then((result) => {
      if (!active) return
      setData(result); setLoadState('ready'); setLoadError('')
    }).catch((error) => {
      if (!active) return
      setLoadError(getApiErrorMessage(error)); setLoadState('error')
    })
    return () => { active = false }
  }, [monthPeriod, reloadKey])

  const reload = useCallback(() => {
    setLoadState('loading'); setLoadError(''); setReloadKey((key) => key + 1)
  }, [])

  return { data, loadState, loadError, reload }
}
