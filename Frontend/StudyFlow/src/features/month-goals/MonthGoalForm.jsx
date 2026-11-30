import { useState } from 'react'

const monthValue = (goal) => goal?.month_period?.slice(0, 7) ?? new Date().toISOString().slice(0, 7)

export default function MonthGoalForm({ goal, isSaving, onCancel, onSave }) {
  const [title, setTitle] = useState(goal?.title ?? '')
  const [description, setDescription] = useState(goal?.description ?? '')
  const [category, setCategory] = useState(goal?.category ?? '')
  const [monthPeriod, setMonthPeriod] = useState(monthValue(goal))
  const [goalStatus, setGoalStatus] = useState(goal?.status ?? 'active')
  const [progress, setProgress] = useState(goal?.progress ?? 0)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    if (!title.trim()) { setError('Введите название цели.'); return }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthPeriod)) { setError('Выберите корректный месяц.'); return }
    setError('')
    try {
      await onSave({ title: title.trim(), description: description.trim() || null, category: category.trim() || null, month_period: monthPeriod, status: goalStatus, progress: Number(progress) })
    } catch { /* Keep entered values visible so the user can correct or retry. */ }
  }

  return (
    <form className="month-goal-form" onSubmit={submit}>
      <h2>{goal ? 'Изменить цель' : 'Новая цель на месяц'}</h2>
      <label className="month-goal-field">Название<input autoFocus maxLength={255} value={title} onChange={(event) => setTitle(event.target.value)} required /></label>
      <label className="month-goal-field">Описание<textarea maxLength={5000} rows={3} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      <div className="month-goal-form-row">
        <label className="month-goal-field">Категория<input maxLength={50} value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Например, здоровье" /></label>
        <label className="month-goal-field">Месяц<input type="month" value={monthPeriod} onChange={(event) => setMonthPeriod(event.target.value)} required /></label>
      </div>
      <div className="month-goal-form-row">
        <label className="month-goal-field">Статус<select value={goalStatus} onChange={(event) => setGoalStatus(event.target.value)}><option value="active">В процессе</option><option value="completed">Выполнена</option><option value="cancelled">Отменена</option></select></label>
        <label className="month-goal-field">Прогресс, %<input type="number" min="0" max="100" value={progress} onChange={(event) => setProgress(event.target.value)} /></label>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="month-goal-form-actions"><button className="secondary-button" type="button" onClick={onCancel} disabled={isSaving}>Отмена</button><button className="primary-button" type="submit" disabled={isSaving}>{isSaving ? 'Сохраняем…' : 'Сохранить'}</button></div>
    </form>
  )
}
