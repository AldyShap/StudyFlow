import { useMemo, useState } from 'react'

const numberFormat = new Intl.NumberFormat('ru-RU')
const dateLabel = (iso) => new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(new Date(`${iso}T12:00:00`))

function StatCard({ label, value, hint }) {
  return <article className="analytics-stat"><span>{label}</span><strong>{value}</strong>{hint && <small>{hint}</small>}</article>
}

function ActivityHeatmap({ activity }) {
  const max = Math.max(1, ...activity.map((day) => day.completed_tasks))
  const firstOffset = (new Date(`${activity[0]?.date}T12:00:00`).getDay() + 6) % 7
  return <div className="heatmap-wrap">
    <div className="heatmap-weekdays" aria-hidden="true"><span>Пн</span><span>Вт</span><span>Ср</span><span>Чт</span><span>Пт</span><span>Сб</span><span>Вс</span></div>
    <div className="heatmap-scroll"><div className="heatmap-grid" style={{ '--heatmap-offset': firstOffset }}>
      {activity.map(({ date, completed_tasks: count }) => <span key={date} className={`heat-cell${count ? ` heat-level-${Math.min(4, Math.ceil(count / max * 4))}` : ''}`} title={`${dateLabel(date)} · ${numberFormat.format(count)} задач`} aria-label={`${dateLabel(date)}: ${count} задач`} />)}
    </div></div>
    <div className="heatmap-legend"><span>Меньше</span>{[0, 1, 2, 3, 4].map((n) => <i key={n} className={`heat-cell${n ? ` heat-level-${n}` : ''}`} />)}<span>Больше</span></div>
  </div>
}

function bucketData(items, mode) {
  const buckets = new Map()
  for (const item of items) {
    const date = new Date(`${item.date}T12:00:00`)
    let key = item.date
    if (mode === 'week') {
      const monday = new Date(date)
      monday.setDate(date.getDate() - ((date.getDay() + 6) % 7))
      key = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`
    } else if (mode === 'month') key = `${item.date.slice(0, 7)}-01`
    buckets.set(key, (buckets.get(key) || 0) + item.completed_tasks)
  }
  return [...buckets].map(([date, count]) => ({ date, count }))
}

function CompletionChart({ items, previousTotal, days }) {
  const [mode, setMode] = useState('day')
  const data = useMemo(() => bucketData(items, mode), [items, mode])
  const max = Math.max(1, ...data.map((point) => point.count))
  const comparison = previousTotal ? Math.round(((items.reduce((sum, item) => sum + item.completed_tasks, 0) - previousTotal) / previousTotal) * 100) : null
  return <>
    <div className="analytics-chart-controls">
      <div className="analytics-tabs" aria-label="Группировка графика">
        {[['day', 'По дням'], ['week', 'По неделям'], ['month', 'По месяцам']].map(([value, label]) => <button key={value} type="button" className={mode === value ? 'selected' : ''} onClick={() => setMode(value)}>{label}</button>)}
      </div>
      {comparison !== null && <span className={comparison >= 0 ? 'trend-up' : 'trend-down'}>{comparison >= 0 ? '+' : ''}{comparison}% к предыдущему периоду</span>}
    </div>
    {data.every((point) => point.count === 0) ? <p className="analytics-empty">За этот период завершённых задач пока нет.</p> : <div className="bar-chart" role="img" aria-label={`Количество завершенных задач ${mode === 'day' ? 'по дням' : mode === 'week' ? 'по неделям' : 'по месяцам'}`}>
      {data.map((point) => <div className="bar-column" key={point.date} title={`${point.date}: ${point.count}`}><span className="bar-value">{point.count || ''}</span><i style={{ height: `${Math.max(point.count ? 5 : 0, point.count / max * 150)}px` }} /><small>{mode === 'month' ? point.date.slice(0, 7) : dateLabel(point.date)}</small></div>)}
    </div>}
    <span className="sr-only">Показан период {days} дней.</span>
  </>
}

function MetricRows({ items, total }) {
  return <div className="analytics-metrics">{items.map(([label, count, color]) => <div className="metric-row" key={label}><div><span>{label}</span><strong>{numberFormat.format(count)}</strong></div><div className="metric-track"><i style={{ width: `${total ? Math.min(100, count / total * 100) : 0}%`, background: color }} /></div></div>)}</div>
}

export default function AnalyticsDashboard({ data, filters, setFilters }) {
  const { overview, activity, distribution, projects, goals, time_distribution: time } = data
  const current = data.current_tasks
  const maxHour = Math.max(1, ...time.by_hour.map((item) => item.count))
  return <div className="analytics-page">
    <header className="analytics-header"><div><p className="eyebrow">StudyFlow · прогресс</p><h1>Аналитика</h1><p className="muted">Регулярность, завершённые задачи и устойчивость ритма.</p></div>
      <div className="analytics-filters"><div className="analytics-tabs">{[7, 30, 90, 365].map((days) => <button type="button" key={days} className={filters.days === days && !filters.start ? 'selected' : ''} onClick={() => setFilters({ days, start: '', end: '' })}>{days === 365 ? 'Год' : `${days} дн.`}</button>)}</div>
        <label>С <input type="date" value={filters.start} max={filters.end || data.local_today} onChange={(event) => setFilters({ ...filters, start: event.target.value })} /></label>
        <label>По <input type="date" value={filters.end} max={data.local_today} onChange={(event) => setFilters({ ...filters, end: event.target.value })} /></label>
      </div>
    </header>
    <section className="analytics-stat-grid" aria-label="Обзор активности">
      <StatCard label="Завершено задач" value={numberFormat.format(overview.completed_tasks)} hint={`событий за ${data.range.days} дн.`} />
      <StatCard label="В среднем за день" value={overview.daily_average} />
      <StatCard label="Текущая серия" value={`${overview.current_streak} дн.`} hint={`рекорд ${overview.longest_streak} дн.`} />
      <StatCard label="Постоянство" value={`${overview.consistency_rate}%`} hint={`${overview.active_days} активных дней`} />
      <StatCard label="Доля выполненных" value={`${overview.completion_rate}%`} hint={`${current.completed_tasks} из ${current.total_tasks} текущих задач`} />
    </section>
    <section className="analytics-panel analytics-completion-panel"><div className="analytics-section-title"><div><p className="eyebrow">Тренд за период</p><h2>Завершение задач</h2><p>Сравнение с предыдущим периодом той же длины</p></div><span>{data.range.start} — {data.range.end}</span></div><CompletionChart items={data.completions} previousTotal={overview.previous_completed_tasks} days={data.range.days} /></section>
    <div className="analytics-two-columns">
      <section className="analytics-panel"><div className="analytics-section-title"><div><h2>Календарь активности</h2><p>Каждая ячейка — день с завершёнными задачами</p></div></div><ActivityHeatmap activity={activity} /></section>
      <section className="analytics-panel analytics-current-state" aria-label="Текущее состояние задач"><div className="analytics-section-title"><div><h2>Состояние задач сейчас</h2><p>Срез по всем задачам</p></div></div><div className="analytics-status-grid">
        <StatCard label="Всего" value={numberFormat.format(current.total_tasks)} />
        <StatCard label="Выполнено" value={numberFormat.format(current.completed_tasks)} />
        <StatCard label="В работе" value={numberFormat.format(current.pending_tasks)} />
        <StatCard label="Просрочено" value={numberFormat.format(current.overdue_tasks)} />
      </div></section>
      <section className="analytics-panel"><div className="analytics-section-title"><div><h2>Сроки задач</h2><p>Просроченные — текущие незавершённые задачи</p></div></div><MetricRows total={distribution.completed_on_time + distribution.completed_late + distribution.currently_overdue} items={[
        ['Завершены в срок', distribution.completed_on_time, 'var(--color-accent-hover)'], ['Завершены позже срока', distribution.completed_late, 'var(--color-pink)'], ['Сейчас просрочены', distribution.currently_overdue, '#f6ca4b'], ['Без срока', distribution.without_deadline, '#63636f'],
      ]} /></section>
      <section className="analytics-panel"><div className="analytics-section-title"><div><h2>Время активности</h2><p>Час завершения задачи по местному времени приложения</p></div></div>{time.has_data ? <div className="hour-chart">{time.by_hour.map(({ hour, count }) => <div key={hour} title={`${hour}:00 · ${count}`}><i style={{ height: `${Math.max(count ? 4 : 0, count / maxHour * 90)}px` }} />{hour % 3 === 0 && <small>{hour}</small>}</div>)}</div> : <p className="analytics-empty">Пока нет истории завершений для этого периода.</p>}</section>
    </div>
    <div className="analytics-two-columns">
      <section className="analytics-panel"><div className="analytics-section-title"><div><h2>Проекты</h2><p>Архивные проекты не входят в общий показатель</p></div></div><div className="analytics-mini-stats"><StatCard label="Всего" value={projects.total} /><StatCard label="Активные" value={projects.active} /><StatCard label="Завершены" value={projects.completed} /></div><div className="analytics-project-progress"><span>Задачи проектов завершены</span><strong>{projects.average_progress}%</strong><div className="metric-track"><i style={{ width: `${projects.average_progress}%` }} /></div><small>{projects.completed_tasks} из {projects.total_tasks} задач</small></div></section>
      <section className="analytics-panel"><div className="analytics-section-title"><div><h2>Цели месяца</h2><p>Прогресс целей задаётся вручную</p></div></div><div className="analytics-mini-stats"><StatCard label="Всего" value={goals.total} /><StatCard label="Активные" value={goals.active} /><StatCard label="Завершены" value={goals.completed} /></div><div className="goal-history">{goals.by_month.slice(-6).map((month) => <div key={month.month}><span>{month.month}</span><strong>{month.completed}/{month.total}</strong><i style={{ width: `${month.total ? month.completed / month.total * 100 : 0}%` }} /></div>)}</div><small>Средний ручной прогресс: {goals.average_progress}% · завершение: {goals.completion_rate}%</small></section>
    </div>
  </div>
}
