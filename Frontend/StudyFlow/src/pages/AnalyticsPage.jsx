import { useState } from 'react'
import AnalyticsDashboard from '../features/analytics/AnalyticsDashboard'
import { useAnalytics } from '../features/analytics/useAnalytics'
import '../features/analytics/analytics.css'

export default function AnalyticsPage() {
  const [filters, setFilters] = useState({ days: 30, start: '', end: '' })
  const { data, loading, error, reload } = useAnalytics(filters)
  if (loading && !data) return <main className="analytics-page"><p className="eyebrow">StudyFlow · прогресс</p><h1>Аналитика</h1><div className="analytics-skeleton"><i /><i /><i /><i /></div><div className="analytics-panel analytics-skeleton-panel" /></main>
  if (error && !data) return <main className="analytics-page"><p className="eyebrow">StudyFlow · прогресс</p><h1>Аналитика</h1><section className="analytics-panel analytics-error"><p>{error}</p><button className="primary-button" type="button" onClick={reload}>Повторить</button></section></main>
  if (!data) return null
  return <><AnalyticsDashboard data={data} filters={filters} setFilters={setFilters} />{error && <p className="analytics-inline-error">{error} <button type="button" onClick={reload}>Повторить</button></p>}</>
}
