import test from 'node:test'
import assert from 'node:assert/strict'
import { formatNotificationTime, getNotificationIcon, getNotificationTarget } from './notificationUtils.js'

test('notification targets open the related task edit flow or project page', () => {
  assert.equal(getNotificationTarget({ related_task_id: 17 }), '/tasks?edit=17')
  assert.equal(getNotificationTarget({ related_project_id: 8 }), '/projects/8')
  assert.equal(getNotificationTarget({}), '/notifications')
})

test('notification types have clear icons and timestamps format safely', () => {
  assert.equal(getNotificationIcon('task_reminder'), '✓')
  assert.equal(getNotificationIcon('project_deadline'), '◆')
  assert.equal(getNotificationIcon('daily_summary'), '☀')
  assert.match(formatNotificationTime('not a date'), /^$/)
  assert.notEqual(formatNotificationTime('2026-11-29T09:30:00'), '')
})
