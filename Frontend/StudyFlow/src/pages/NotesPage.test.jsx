import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../features/notes/notesApi', () => ({
  getNotes: vi.fn(), createNote: vi.fn(), updateNote: vi.fn(), deleteNote: vi.fn(),
}))

import { createNote, deleteNote, getNotes, updateNote } from '../features/notes/notesApi'
import NotesPage from './NotesPage'

const note = { id: 7, title: 'Algebra', content: 'Linear equations', created_at: '2026-12-01T10:00:00', updated_at: '2026-12-01T10:00:00' }
const renderPage = () => render(<MemoryRouter><NotesPage /></MemoryRouter>)

describe('NotesPage', () => {
  afterEach(() => cleanup())

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('confirm', vi.fn(() => true))
    getNotes.mockResolvedValue([note])
  })

  it('creates and displays a note through the API', async () => {
    createNote.mockResolvedValue({ note: { ...note, id: 8, title: 'Biology', content: 'Cells' } })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /создать заметку/i }))
    fireEvent.change(screen.getByLabelText('Заголовок'), { target: { value: 'Biology' } })
    fireEvent.change(screen.getByLabelText('Содержимое'), { target: { value: 'Cells' } })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
    await screen.findByRole('heading', { name: 'Biology' })
    expect(createNote).toHaveBeenCalledWith({ title: 'Biology', content: 'Cells' })
  })

  it('edits a note through the API and shows the saved content', async () => {
    updateNote.mockResolvedValue({})
    renderPage()
    fireEvent.click(await screen.findByText('Algebra'))
    fireEvent.click(await screen.findByRole('button', { name: 'Редактировать' }))
    fireEvent.change(screen.getByLabelText('Заголовок'), { target: { value: 'Algebra II' } })
    fireEvent.change(screen.getByLabelText('Содержимое'), { target: { value: 'Quadratics' } })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
    await screen.findByRole('heading', { name: 'Algebra II' })
    expect(updateNote).toHaveBeenCalledWith(7, { title: 'Algebra II', content: 'Quadratics' })
  })

  it('deletes the selected note after confirmation', async () => {
    deleteNote.mockResolvedValue({})
    renderPage()
    fireEvent.click(await screen.findByText('Algebra'))
    fireEvent.click(await screen.findByRole('button', { name: 'Удалить' }))
    await waitFor(() => expect(deleteNote).toHaveBeenCalledWith(7))
    expect(await screen.findByText('Заметок пока нет')).toBeTruthy()
  })

  it('shows API errors and the empty list state', async () => {
    getNotes.mockRejectedValueOnce(new Error('offline'))
    renderPage()
    expect((await screen.findByRole('alert')).textContent).toContain('offline')
    getNotes.mockResolvedValueOnce([])
    fireEvent.click(screen.getByRole('button', { name: 'Попробовать снова' }))
    expect(await screen.findByText('Заметок пока нет')).toBeTruthy()
  })
})
