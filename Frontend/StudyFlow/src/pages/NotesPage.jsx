import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Link, useBlocker, useSearchParams } from 'react-router-dom'
import { getApiErrorMessage } from '../lib/api/errors'
import { createNote, deleteNote, getNotes, updateNote } from '../features/notes/notesApi'
import { createNoteSession, getWikiQuery, insertWikiLink } from '../features/notes/noteSession'
import { getGraphNodeDetails } from '../features/graph/graphApi'
import '../features/notes/notes.css'

function formatDate(value) {
  const date = new Date(value)
  return value && !Number.isNaN(date.getTime()) ? new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }).format(date) : '—'
}

export default function NotesPage() {
  const [params, setParams] = useSearchParams()
  const selectedId = params.get('note')
  const [notes, setNotes] = useState([])
  const [loadState, setLoadState] = useState('loading')
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [switching, setSwitching] = useState(false)
  const [wiki, setWiki] = useState(null)
  const [wikiIndex, setWikiIndex] = useState(0)
  const [related, setRelated] = useState({ state: 'idle', nodes: [] })
  const [revision, setRevision] = useState(0)
  const [, refresh] = useReducer((value) => value + 1, 0)
  const [session, setSession] = useState(null)
  const sessionRef = useRef(null)
  const textareaRef = useRef(null)
  const notesRef = useRef(notes)
  const paramsRef = useRef(params)
  const handledCreation = useRef(null)
  const lastSelectedId = useRef(selectedId)

  useEffect(() => { notesRef.current = notes }, [notes])
  useEffect(() => { paramsRef.current = params }, [params])

  const openSession = useCallback((note) => {
    const session = createNoteSession(note, {
      create: createNote, update: updateNote, onChange: refresh,
      onSaved: (saved) => {
        setNotes((current) => {
          const previous = current.find((item) => item.id === saved.id)
          const next = { ...previous, ...saved, updated_at: new Date().toISOString() }
          return previous ? current.map((item) => item.id === saved.id ? next : item) : [next, ...current]
        })
        setRevision((value) => value + 1)
      },
    })
    sessionRef.current = session
    setSession(session)
    setWiki(null)
    setWikiIndex(0)
    refresh()
  }, [])

  const load = useCallback(async (signal) => {
    try {
      const result = await getNotes({ signal })
      if (signal?.aborted) return
      notesRef.current = result
      setNotes(result)
      const id = paramsRef.current.get('note')
      if (result.length) openSession(result.find((note) => String(note.id) === id) ?? result[0])
      setLoadState('ready')
      setError('')
    } catch (cause) {
      if (signal?.aborted) return
      setError(getApiErrorMessage(cause))
      setLoadState('error')
    }
  }, [openSession])

  useEffect(() => {
    const controller = new AbortController()
    queueMicrotask(() => { if (!controller.signal.aborted) load(controller.signal) })
    return () => controller.abort()
  }, [load])

  const dirty = Boolean(session?.isDirty())
  const busy = Boolean(session?.flight)
  const blocker = useBlocker(useCallback(({ currentLocation, nextLocation }) => {
    const current = sessionRef.current
    if (!current || (!current.isDirty() && !current.flight)) return false
    const nextId = new URLSearchParams(nextLocation.search).get('note')
    if (currentLocation.pathname === nextLocation.pathname && nextId === String(current.id)) return false
    return currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search
  }, []))

  useEffect(() => {
    if (blocker.state !== 'blocked') return
    let active = true
    const current = sessionRef.current
    Promise.resolve(current?.flush()).then((ok) => {
      if (!active) return
      if (ok !== false) blocker.proceed()
      else blocker.reset()
    })
    return () => { active = false }
  }, [blocker])

  useEffect(() => {
    if (!dirty && !busy) return undefined
    function protect(event) { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [dirty, busy])

  useEffect(() => {
    if (!session || !dirty || busy || session.error || !session.draft.title.trim()) return undefined
    const timer = window.setTimeout(() => session.flush(), 850)
    return () => window.clearTimeout(timer)
  }, [session, dirty, busy, session?.draft, session?.error])

  // Browser history and graph links can select a note through the URL.
  useEffect(() => {
    if (lastSelectedId.current === selectedId) return
    lastSelectedId.current = selectedId
    const current = sessionRef.current
    if (String(current?.id) === selectedId || (selectedId === null && current?.id === null)) return
    const next = selectedId === null ? notesRef.current[0]
      : notesRef.current.find((note) => String(note.id) === selectedId)
    if (next && !current?.isDirty() && !current?.flight) openSession(next)
  }, [selectedId, openSession])

  useEffect(() => {
    const id = session?.id
    if (!id) return
    const controller = new AbortController()
    queueMicrotask(() => {
      if (!controller.signal.aborted) setRelated({ state: 'loading', nodes: [] })
    })
    getGraphNodeDetails('note:' + id, { signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) setRelated({ state: 'ready', nodes: result.related_nodes ?? [] })
    }).catch(() => {
      if (!controller.signal.aborted) setRelated({ state: 'error', nodes: [] })
    })
    return () => controller.abort()
  }, [session?.id, revision])

  useEffect(() => {
    if (!session?.created || handledCreation.current === session.id) return
    handledCreation.current = session.id
    const next = new URLSearchParams(params)
    next.set('note', String(session.id))
    setParams(next, { replace: true })
  }, [session, session?.id, params, setParams])

  const visible = useMemo(() => notes.filter((note) => (note.title ?? '').toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())), [notes, search])
  const suggestions = useMemo(() => {
    if (!wiki) return []
    const query = wiki.query.toLocaleLowerCase()
    const counts = new Map()
    for (const note of notes) counts.set(note.title, (counts.get(note.title) ?? 0) + 1)
    return notes.filter((note) => note.id !== session?.id && note.title?.toLocaleLowerCase().includes(query)
      && !/[\x5b\x5d\n]/.test(note.title) && counts.get(note.title) === 1)
  }, [notes, wiki, session?.id])

  function setLocation(id, replace = false) {
    const next = new URLSearchParams(paramsRef.current)
    if (id) next.set('note', String(id))
    else next.delete('note')
    setParams(next, { replace })
  }

  async function switchTo(note) {
    if (switching || (note && note.id === sessionRef.current?.id)) return
    setSwitching(true)
    const ok = await sessionRef.current?.flush()
    if (ok === false) { setSwitching(false); return }
    openSession(note)
    setLocation(note?.id ?? null)
    setSwitching(false)
  }

  function change(field, value) { sessionRef.current?.change(field, value) }
  function save() { return sessionRef.current?.flush() }

  useEffect(() => {
    function shortcut(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        sessionRef.current?.flush()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])

  useEffect(() => {
    function beforeLogout(event) { event.detail.pending = sessionRef.current?.flush() ?? Promise.resolve(true) }
    function saveWhenHidden() {
      if (document.visibilityState === 'hidden') sessionRef.current?.flush()
    }
    window.addEventListener('studyflow:before-logout', beforeLogout)
    document.addEventListener('visibilitychange', saveWhenHidden)
    return () => {
      window.removeEventListener('studyflow:before-logout', beforeLogout)
      document.removeEventListener('visibilitychange', saveWhenHidden)
    }
  }, [])

  function chooseWiki(note) {
    if (!wiki || !note || !sessionRef.current) return
    const result = insertWikiLink(sessionRef.current.draft.content, wiki, note.title)
    change('content', result.text)
    setWiki(null)
    requestAnimationFrame(() => {
      textareaRef.current?.focus()
      textareaRef.current?.setSelectionRange(result.cursor, result.cursor)
    })
  }

  function updateWiki(element) {
    setWiki(getWikiQuery(element.value, element.selectionStart))
    setWikiIndex(0)
  }

  function editorKey(event) {
    if (!wiki) return
    if (event.key === 'Escape') { event.preventDefault(); setWiki(null) }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setWikiIndex((index) => suggestions.length ? (index + (event.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length : 0)
    } else if (event.key === 'Enter' && suggestions[wikiIndex]) {
      event.preventDefault()
      chooseWiki(suggestions[wikiIndex])
    }
  }

  async function remove() {
    const current = sessionRef.current
    if (!current?.id || !window.confirm('Удалить заметку «' + current.draft.title + '»?')) return
    setSwitching(true)
    try {
      if (!(await current.flush())) return
      await deleteNote(current.id)
      const remaining = notesRef.current.filter((note) => note.id !== current.id)
      setNotes(remaining)
      if (remaining.length) openSession(remaining[0])
      else {
        sessionRef.current = null
        setSession(null)
      }
      setLocation(remaining[0]?.id ?? null)
      setError('')
    } catch (cause) { setError(getApiErrorMessage(cause)) }
    finally { setSwitching(false) }
  }

  const status = busy ? 'Saving…' : session?.error ? 'Save failed' : dirty ? 'Unsaved changes' : 'Saved'
  const hasEditor = Boolean(session)
  return <section className="notes-page" aria-labelledby="notes-page-title">
    <header className="notes-page-header">
      <div><p className="eyebrow">Личная база знаний</p><h1 id="notes-page-title">Заметки</h1><p>Заметки и ссылки между ними.</p></div>
      <div className="notes-header-actions"><Link className="secondary-button notes-graph-link" to="/notes/graph">Открыть граф ↗</Link>
        <button className="primary-button" type="button" disabled={switching} onClick={() => switchTo(null)}>+ Создать заметку</button></div>
    </header>
    {loadState === 'loading' && <div className="notes-page-state" role="status">Загружаем заметки…</div>}
    {loadState === 'error' && <div className="notes-page-state" role="alert"><p>{error}</p><button className="secondary-button" onClick={() => load()}>Повторить</button></div>}
    {loadState === 'ready' && <div className="notes-workspace">
      <aside className="notes-sidebar">
        <label className="notes-search"><span className="visually-hidden">Поиск заметок</span><input type="search" placeholder="Поиск заметок…" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <div className="notes-list" aria-label="Список заметок">
          {visible.map((note) => <button type="button" key={note.id} className={'notes-list-item' + (session?.id === note.id ? ' is-active' : '')}
            aria-current={session?.id === note.id ? 'true' : undefined} disabled={switching} onClick={() => switchTo(note)}><strong>{note.title || 'Без названия'}</strong></button>)}
          {!visible.length && <p className="notes-list-empty">{search ? 'Ничего не найдено.' : 'Заметок пока нет.'}</p>}
        </div>
      </aside>
      {hasEditor && <article className="notes-editor">
        <div className="notes-toolbar">
          <span className={'notes-save-status' + (session.error ? ' is-error' : '')} role="status">{status}</span>
          <div className="notes-note-actions">
            {session.id && <button className="notes-delete-button" type="button" disabled={switching} onClick={remove}>Удалить</button>}
            <button type="button" className="primary-button" disabled={switching || busy || !dirty || !session.draft.title.trim()} onClick={save}>{session.error ? 'Retry' : 'Сохранить'}</button>
          </div>
        </div>
        {session.error && <p className="notes-form-error" role="alert">{getApiErrorMessage(session.error)}</p>}
        {dirty && !session.draft.title.trim() && <p className="notes-form-error" role="status">Добавьте заголовок для сохранения.</p>}
        <label className="notes-title-field"><span className="visually-hidden">Заголовок</span>
          <input maxLength={255} placeholder="Название заметки" value={session.draft.title} disabled={switching} onBlur={save} onChange={(event) => change('title', event.target.value)} /></label>
        <label className="notes-field"><span className="visually-hidden">Содержимое</span>
          <textarea ref={textareaRef} placeholder="Начните писать. Для ссылки введите [[" value={session.draft.content} disabled={switching}
            aria-autocomplete="list" aria-controls={wiki ? 'notes-wiki-options' : undefined}
            aria-activedescendant={wiki && suggestions[wikiIndex] ? 'notes-wiki-' + suggestions[wikiIndex].id : undefined}
            onChange={(event) => { change('content', event.target.value); updateWiki(event.target) }}
            onClick={(event) => updateWiki(event.currentTarget)} onKeyDown={editorKey}
            onBlur={() => { setWiki(null); save() }} /></label>
        {wiki && <div id="notes-wiki-options" className="notes-wiki-menu" role="listbox" aria-label="Заметки для ссылки">
          {suggestions.length ? suggestions.map((note, index) => <button type="button" key={note.id} role="option" aria-selected={index === wikiIndex}
            id={'notes-wiki-' + note.id}
            onMouseDown={(event) => event.preventDefault()} onClick={() => chooseWiki(note)}>{note.title}</button>) : <p>Подходящих заметок нет.</p>}
        </div>}
      </article>}
      <aside className="notes-related">
        <h2>Связи</h2>
        {session?.id && <><p className="notes-meta">Обновлено: {formatDate(notes.find((note) => note.id === session.id)?.updated_at)}</p>
          {related.state === 'loading' && <p>Загружаем связи…</p>}
          {related.state === 'error' && <p>Не удалось загрузить связи.</p>}
          {related.state === 'ready' && !related.nodes.length && <p>Связей пока нет.</p>}
          {related.nodes.map((node) => node.type === 'note'
            ? <button key={node.id} type="button" className="notes-related-link" onClick={() => switchTo(notes.find((note) => 'note:' + note.id === node.id))}>{node.title}</button>
            : <Link key={node.id} className="notes-related-link" to={node.navigation_target}>{node.title}</Link>)}</>}
        {!session?.id && <p>Связи появятся после сохранения.</p>}
      </aside>
    </div>}
  </section>
}
