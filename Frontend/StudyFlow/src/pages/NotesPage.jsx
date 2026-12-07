import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getApiErrorMessage } from '../lib/api/errors'
import { getNotes } from '../features/notes/notesApi'
import '../features/notes/notes.css'

export default function NotesPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedId = searchParams.get('note')
  const [notes, setNotes] = useState([])
  const [loadState, setLoadState] = useState('loading')
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    getNotes({ signal: controller.signal }).then((result) => {
      if (!active) return
      setNotes(result)
      setLoadState('ready')
    }).catch((loadError) => {
      if (!active || controller.signal.aborted) return
      setError(getApiErrorMessage(loadError))
      setLoadState('error')
    })
    return () => { active = false; controller.abort() }
  }, [])

  const selectedNote = notes.find((note) => String(note.id) === selectedId)
  function selectNote(noteId) {
    const next = new URLSearchParams(searchParams)
    if (noteId) next.set('note', String(noteId))
    else next.delete('note')
    setSearchParams(next)
  }

  return (
    <section className="notes-page" aria-labelledby="notes-page-title">
      <header className="notes-page-header">
        <div><p className="eyebrow">Личная база знаний</p><h1 id="notes-page-title">Заметки</h1>
          <p>Заметки и ссылки между ними.</p></div>
        <Link className="secondary-button notes-graph-link" to="/notes/graph">Открыть граф ↗</Link>
      </header>
      {loadState === 'loading' && <div className="notes-page-state" role="status">Загружаем заметки…</div>}
      {loadState === 'error' && <div className="notes-page-state notes-page-error" role="alert">{error}</div>}
      {loadState === 'ready' && !notes.length && (
        <div className="notes-page-state"><h2>Заметок пока нет</h2><p>Создание и редактирование заметок пока недоступно.</p></div>
      )}
      {loadState === 'ready' && notes.length > 0 && (
        <div className="notes-page-layout">
          <nav className="notes-list" aria-label="Список заметок">
            {notes.map((note) => (
              <button key={note.id} className={`notes-list-item${String(note.id) === selectedId ? ' is-active' : ''}`}
                type="button" onClick={() => selectNote(note.id)}>
                <strong>{note.title || 'Без названия'}</strong>
                <span>{note.content?.trim() || 'Пустая заметка'}</span>
              </button>
            ))}
          </nav>
          <article className="notes-preview">
            {selectedNote ? <>
              <div className="notes-preview-heading"><div><p className="eyebrow">Заметка</p><h2>{selectedNote.title || 'Без названия'}</h2></div>
                <button type="button" className="secondary-button" onClick={() => selectNote(null)}>Закрыть</button></div>
              <p className="notes-preview-content">{selectedNote.content || 'В этой заметке пока нет содержимого.'}</p>
              <small>Создано: {selectedNote.created_at ? new Date(selectedNote.created_at).toLocaleString() : '—'}</small>
            </> : <div className="notes-preview-empty"><h2>Выберите заметку</h2><p>Содержимое заметки появится здесь.</p></div>}
          </article>
        </div>
      )}
    </section>
  )
}
