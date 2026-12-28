// One session serializes writes, including edits made while a request is pending.
function newCreationKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function createNoteSession(note, { create, update, onChange, onSaved }) {
  const creationKey = note ? null : newCreationKey()
  const session = {
    id: note?.id ?? null,
    draft: { title: note?.title ?? '', content: note?.content ?? '' },
    saved: { title: note?.title ?? '', content: note?.content ?? '' },
    flight: null, error: null,
  }
  const dirty = () => session.draft.title !== session.saved.title || session.draft.content !== session.saved.content
  session.isDirty = dirty
  session.change = (field, value) => {
    session.draft = { ...session.draft, [field]: value }
    session.error = null
    onChange()
  }
  session.flush = () => {
    if (session.flight) return session.flight
    if (!dirty() || !session.draft.title.trim()) return Promise.resolve(!dirty())
    session.error = null
    // Start in a microtask so flight is assigned before callbacks can run.
    session.flight = Promise.resolve().then(async () => {
      while (dirty() && session.draft.title.trim()) {
        const snapshot = { ...session.draft }
        const payload = { ...snapshot, title: snapshot.title.trim() }
        try {
          let result
          if (session.id === null) {
            result = await create(payload, creationKey)
            if (!result?.note?.id) throw new Error('Сервер не вернул созданную заметку.')
            session.id = result.note.id
            session.created = true
            // A retry may return a note created before the previous response was lost.
            if (result.note.title !== undefined && (result.note.title !== payload.title
              || (result.note.content ?? '') !== payload.content)) {
              await update(session.id, payload)
            }
          } else {
            result = await update(session.id, payload)
          }
          session.saved = snapshot
          onSaved({ ...result?.note, id: session.id, ...payload })
          onChange()
        } catch (error) {
          session.error = error
          return false
        }
      }
      return !dirty()
    }).finally(() => {
      session.flight = null
      onChange()
    })
    onChange()
    return session.flight
  }
  return session
}

export function getWikiQuery(text, cursor) {
  const before = text.slice(0, cursor)
  const match = /\[\[([^\x5b\x5d\n]*)$/.exec(before)
  if (!match) return null
  return { start: cursor - match[0].length, end: cursor, query: match[1] }
}

export function insertWikiLink(text, query, title) {
  const suffix = text.slice(query.end)
  const close = suffix.startsWith(']]') ? 2 : 0
  const link = `[[${title}]]`
  return { text: text.slice(0, query.start) + link + suffix.slice(close), cursor: query.start + link.length }
}
