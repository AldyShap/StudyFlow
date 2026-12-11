import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getApiErrorMessage } from '../lib/api/errors'
import { createNote, deleteNote, getNotes, updateNote } from '../features/notes/notesApi'
import '../features/notes/notes.css'

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

export default function NotesPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedId = searchParams.get('note')
  const [notes, setNotes] = useState([])
  const [loadState, setLoadState] = useState('loading')
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState({ title: '', content: '' })
  const [saving, setSaving] = useState(false)
  const [actionMessage, setActionMessage] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    getNotes({ signal: controller.signal }).then((result) => {
      setNotes(result)
      setLoadState('ready')
      setError('')
    }).catch((loadError) => {
      if (controller.signal.aborted) return
      setError(getApiErrorMessage(loadError))
      setLoadState('error')
    })
    return () => controller.abort()
  }, [])

  const visibleNotes = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase()
    return notes.filter((note) => `${note.title ?? ''} ${note.content ?? ''}`.toLocaleLowerCase().includes(normalized))
  }, [notes, query])
  const selectedNote = notes.find((note) => String(note.id) === selectedId)
  const isDirty = editing && (draft.title !== (selectedNote?.title ?? '') || draft.content !== (selectedNote?.content ?? ''))

  useEffect(() => {
    if (!isDirty) return undefined
    const preventAccidentalExit = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', preventAccidentalExit)
    return () => window.removeEventListener('beforeunload', preventAccidentalExit)
  }, [isDirty])

  function selectNote(noteId) {
    const next = new URLSearchParams(searchParams)
    if (noteId) next.set('note', String(noteId))
    else next.delete('note')
    setSearchParams(next)
  }

  function closeEditor() {
    if (isDirty && !window.confirm('Отбросить несохранённые изменения?')) return
    setEditing(false)
  }

  function startCreate() {
    if (editing && isDirty && !window.confirm('Отбросить несохранённые изменения?')) return
    selectNote(null)
    setDraft({ title: '', content: '' })
    setActionMessage('')
    setEditing(true)
  }

  function startEdit() {
    setDraft({ title: selectedNote?.title ?? '', content: selectedNote?.content ?? '' })
    setActionMessage('')
    setEditing(true)
  }

  async function save(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setActionMessage('')
    try {
      if (selectedNote) {
        await updateNote(selectedNote.id, { title: draft.title.trim(), content: draft.content })
        setNotes((current) => current.map((note) => note.id === selectedNote.id
          ? { ...note, title: draft.title.trim(), content: draft.content, updated_at: new Date().toISOString() }
          : note))
        setActionMessage('Заметка сохранена.')
      } else {
        const result = await createNote({ title: draft.title.trim(), content: draft.content })
        const created = result?.note
        if (!created) throw new Error('Сервер не вернул созданную заметку.')
        setNotes((current) => [created, ...current])
        selectNote(created.id)
        setActionMessage('Заметка создана.')
      }
      setEditing(false)
    } catch (saveError) {
      setError(getApiErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  async function removeSelected() {
    if (!selectedNote || !window.confirm(`Удалить заметку «${selectedNote.title || 'Без названия'}»?`)) return
    setSaving(true)
    setError('')
    setActionMessage('')
    try {
      await deleteNote(selectedNote.id)
      setNotes((current) => current.filter((note) => note.id !== selectedNote.id))
      selectNote(null)
      setEditing(false)
      setActionMessage('Заметка удалена.')
    } catch (deleteError) {
      setError(getApiErrorMessage(deleteError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="notes-page" aria-labelledby="notes-page-title">
      <header className="notes-page-header">
        <div><p className="eyebrow">Личная база знаний</p><h1 id="notes-page-title">Заметки</h1><p>Заметки и ссылки между ними.</p></div>
        <div className="notes-header-actions"><Link className="secondary-button notes-graph-link" to="/notes/graph">Открыть граф ↗</Link><button className="primary-button" type="button" onClick={startCreate}>+ Создать заметку</button></div>
      </header>
      {loadState === 'loading' && <div className="notes-page-state" role="status">Загружаем заметки…</div>}
      {loadState === 'error' && <div className="notes-page-state notes-page-error" role="alert"><p>{error}</p><button className="secondary-button" type="button" onClick={() => { setLoadState('loading'); getNotes().then((result) => { setNotes(result); setLoadState('ready'); setError('') }).catch((loadError) => { setError(getApiErrorMessage(loadError)); setLoadState('error') }) }}>Попробовать снова</button></div>}
      {loadState === 'ready' && error && !editing && <p className="notes-form-error" role="alert">{error}</p>}
      {actionMessage && <p className="notes-feedback" role="status">{actionMessage}</p>}
      {loadState === 'ready' && !notes.length && !editing && <div className="notes-page-state"><h2>Заметок пока нет</h2><p>Создайте первую заметку, чтобы сохранить свои знания.</p><button className="primary-button" type="button" onClick={startCreate}>Создать заметку</button></div>}
      {loadState === 'ready' && (notes.length > 0 || editing) && (
        <div className={`notes-page-layout${selectedNote || editing ? ' has-selection' : ''}`}>
          <label className="notes-search"><span className="visually-hidden">Поиск заметок</span><input type="search" placeholder="Поиск по заметкам…" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          {selectedNote || editing ? <article className="notes-preview">
            <button className="notes-back-button" type="button" onClick={() => { if (editing && isDirty && !window.confirm('Отбросить несохранённые изменения?')) return; setEditing(false); selectNote(null) }}>← Все заметки</button>
            {editing ? <form className="notes-editor" onSubmit={save}>
              <div className="notes-preview-heading"><div><p className="eyebrow">{selectedNote ? 'Редактирование' : 'Новая заметка'}</p><h2>{selectedNote ? 'Изменить заметку' : 'Создать заметку'}</h2></div><button type="button" className="secondary-button" onClick={closeEditor} disabled={saving}>Отмена</button></div>
              <label className="notes-field">Заголовок<input autoFocus required maxLength={255} value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} /></label>
              <label className="notes-field">Содержимое<textarea rows={14} value={draft.content} onChange={(event) => setDraft((current) => ({ ...current, content: event.target.value }))} /></label>
              {error && <p className="notes-form-error" role="alert">{error}</p>}
              <div className="notes-editor-actions"><button type="button" className="secondary-button" onClick={closeEditor} disabled={saving}>Отмена</button><button type="submit" className="primary-button" disabled={saving || !draft.title.trim()}>{saving ? 'Сохраняем…' : 'Сохранить'}</button></div>
            </form> : selectedNote ? <>
              <div className="notes-preview-heading"><div><p className="eyebrow">Заметка</p><h2>{selectedNote.title || 'Без названия'}</h2></div><div className="notes-note-actions"><button type="button" className="secondary-button" onClick={startEdit}>Редактировать</button><button type="button" className="notes-delete-button" onClick={removeSelected} disabled={saving}>Удалить</button></div></div>
              <p className="notes-preview-content">{selectedNote.content || 'В этой заметке пока нет содержимого.'}</p>
              <small>Создано: {formatDate(selectedNote.created_at)}{selectedNote.updated_at && ` · Обновлено: ${formatDate(selectedNote.updated_at)}`}</small>
            </> : <div className="notes-preview-empty"><h2>Выберите заметку</h2><p>Содержимое заметки появится здесь.</p></div>}
          </article> : <div className="notes-card-grid" aria-label="Список заметок">
            {visibleNotes.map((note, index) => <button key={note.id} className={`notes-card note-tone-${index % 4}`} type="button" onClick={() => { if (editing && isDirty && !window.confirm('Отбросить несохранённые изменения?')) return; setEditing(false); selectNote(note.id) }}>
              <span className="notes-card-kicker">Заметка</span><strong>{note.title || 'Без названия'}</strong><span className="notes-card-copy">{note.content?.trim() || 'Пустая заметка'}</span><small>{formatDate(note.updated_at ?? note.created_at)}</small>
            </button>)}
            {!visibleNotes.length && <div className="notes-page-state notes-filter-empty"><h2>Ничего не найдено</h2><p>Попробуйте изменить запрос поиска.</p></div>}
          </div>}
        </div>
      )}
    </section>
  )
}
