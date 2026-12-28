import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

vi.mock('../features/notes/notesApi', () => ({
  getNotes: vi.fn(), createNote: vi.fn(), updateNote: vi.fn(), deleteNote: vi.fn(),
}))
vi.mock('../features/graph/graphApi', () => ({ getGraphNodeDetails: vi.fn() }))

import { createNote, deleteNote, getNotes, updateNote } from '../features/notes/notesApi'
import { getGraphNodeDetails } from '../features/graph/graphApi'
import NotesPage from './NotesPage'

const first = { id: 7, title: 'Algebra', content: 'Linear equations' }
const second = { id: 8, title: 'Biology', content: 'Cells' }
function renderPage() {
  const router = createMemoryRouter([{ path: '/notes', element: <NotesPage /> }, { path: '/other', element: <p>Other page</p> }], { initialEntries: ['/notes?note=7'] })
  render(<RouterProvider router={router} />)
  return router
}

describe('Notes workspace', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubGlobal('confirm', vi.fn(() => true))
    getNotes.mockResolvedValue([first, second])
    getGraphNodeDetails.mockResolvedValue({ related_nodes: [] })
    updateNote.mockResolvedValue({})
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('creates once and edits the created note', async () => {
    createNote.mockResolvedValue({ note: { id: 9, title: 'New', content: '' } })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /создать заметку/i }))
    await waitFor(() => expect(screen.getByLabelText('Заголовок').value).toBe(''))
    fireEvent.change(screen.getByLabelText('Заголовок'), { target: { value: 'New' } })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
    await waitFor(() => expect(createNote).toHaveBeenCalledTimes(1))
    await screen.findByRole('button', { name: 'New' })
    fireEvent.change(screen.getByLabelText('Содержимое'), { target: { value: 'Body' } })
    fireEvent.keyDown(window, { key: 's', ctrlKey: true })
    await waitFor(() => expect(updateNote).toHaveBeenCalledWith(9, { title: 'New', content: 'Body' }))
  })

  it('debounces edits and retains a failed draft for retry', async () => {
    updateNote.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({})
    renderPage()
    const input = await screen.findByLabelText('Содержимое')
    fireEvent.change(input, { target: { value: 'Changed' } })
    expect(screen.getByRole('status').textContent).toBe('Unsaved changes')
    await screen.findByText('Save failed', {}, { timeout: 2500 })
    expect(input.value).toBe('Changed')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText('Saved')
    expect(updateNote).toHaveBeenCalledTimes(2)
  })

  it('saves before switching and deletes after confirmation', async () => {
    deleteNote.mockResolvedValue({})
    renderPage()
    fireEvent.change(await screen.findByLabelText('Содержимое'), { target: { value: 'New content' } })
    fireEvent.click(screen.getByRole('button', { name: 'Biology' }))
    await waitFor(() => expect(screen.getByLabelText('Содержимое').value).toBe('Cells'))
    expect(updateNote).toHaveBeenCalledWith(7, { title: 'Algebra', content: 'New content' })
    fireEvent.click(screen.getByRole('button', { name: 'Удалить' }))
    await waitFor(() => expect(deleteNote).toHaveBeenCalledWith(8))
    await waitFor(() => expect(screen.getByLabelText('Заголовок').value).toBe('Algebra'))
  })

  it('filters wikilinks and inserts at the cursor with keyboard selection', async () => {
    renderPage()
    const input = await screen.findByLabelText('Содержимое')
    fireEvent.change(input, { target: { value: 'Read [[Bio after', selectionStart: 10 } })
    expect(screen.getByRole('option', { name: 'Biology' })).toBeTruthy()
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(input.value).toBe('Read [[Biology]] after')
  })

  it('keeps navigation blocked when saving fails', async () => {
    updateNote.mockRejectedValue(new Error('offline'))
    const router = renderPage()
    fireEvent.change(await screen.findByLabelText('Содержимое'), { target: { value: 'Unsaved' } })
    await router.navigate('/other')
    await screen.findByText('Save failed')
    expect(router.state.location.pathname).toBe('/notes')
    expect(screen.getByLabelText('Содержимое').value).toBe('Unsaved')
  })

  it('shows load errors and retries', async () => {
    getNotes.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([])
    renderPage()
    expect((await screen.findByRole('alert')).textContent).toContain('offline')
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    await screen.findByText('Заметок пока нет.')
  })
})
