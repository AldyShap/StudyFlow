import { describe, expect, it, vi } from 'vitest'
import { createNoteSession, getWikiQuery, insertWikiLink } from './noteSession'

describe('note session', () => {
  it('serializes edits during creation without duplicate posts or stale drafts', async () => {
    let finish
    const create = vi.fn(() => new Promise((resolve) => { finish = resolve }))
    const update = vi.fn().mockResolvedValue({})
    const session = createNoteSession(null, { create, update, onChange: vi.fn(), onSaved: vi.fn() })
    session.change('title', 'Title')
    const saving = session.flush()
    await Promise.resolve()
    session.change('content', 'Newer')
    expect(session.flush()).toBe(saving)
    finish({ note: { id: 1 } })
    expect(await saving).toBe(true)
    expect(create).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledWith(1, { title: 'Title', content: 'Newer' })
    expect(session.draft.content).toBe('Newer')
  })
  it('preserves text around a wikilink and avoids duplicate closing brackets', () => {
    const text = 'See [[Al]] later'
    const query = getWikiQuery(text, 8)
    expect(insertWikiLink(text, query, 'Algebra').text).toBe('See [[Algebra]] later')
  })
  it('reuses the creation key after a lost response and updates the recovered note', async () => {
    const create = vi.fn().mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ note: { id: 4, title: 'Original', content: '' } })
    const update = vi.fn().mockResolvedValue({})
    const session = createNoteSession(null, { create, update, onChange: vi.fn(), onSaved: vi.fn() })
    session.change('title', 'Original')
    expect(await session.flush()).toBe(false)
    session.change('content', 'Newer')
    expect(await session.flush()).toBe(true)
    expect(create.mock.calls[0][1]).toBe(create.mock.calls[1][1])
    expect(update).toHaveBeenCalledWith(4, { title: 'Original', content: 'Newer' })
  })
})
