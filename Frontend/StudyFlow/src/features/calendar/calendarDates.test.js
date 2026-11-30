import test from 'node:test'
import assert from 'node:assert/strict'
import { fromDateKey, getVisibleRange, makeCalendarDays, makeCalendarEvents, shiftCalendarDate, toDateKey } from './calendarDates.js'

test('month view starts Monday and spans six weeks', () => {
  const range = getVisibleRange(new Date(2026, 10, 29, 12), 'month')
  const days = makeCalendarDays(range.start, range.end)
  assert.equal(range.start, '2026-10-26')
  assert.equal(days.length, 42)
  assert.equal(fromDateKey(days[0]).getDay(), 1)
})

test('week and day views use local calendar dates', () => {
  const anchor = new Date(2026, 10, 29, 12)
  assert.deepEqual(getVisibleRange(anchor, 'week'), { start: '2026-11-23', end: '2026-11-29' })
  assert.deepEqual(getVisibleRange(anchor, 'day'), { start: '2026-11-29', end: '2026-11-29' })
  assert.equal(toDateKey(shiftCalendarDate(anchor, 'week', 1)), '2026-12-06')
})

test('calendar events include task deadlines and project start and deadline dates', () => {
  const events = makeCalendarEvents({
    tasks: [{ id: 5, title: 'Task', deadline: '2026-11-29T14:30:00', status: 'completed', category: 'Study' }],
    projects: [{ id: 8, title: 'Project', start_date: '2026-11-20', deadline: '2026-11-30T12:00:00', status: 'active' }],
  })
  assert.equal(events.length, 3)
  assert.equal(events[0].date, '2026-11-29')
  assert.equal(events[0].time, '14:30')
  assert.deepEqual(events.filter((item) => item.kind === 'project').map((item) => item.date), ['2026-11-20', '2026-11-30'])
})
