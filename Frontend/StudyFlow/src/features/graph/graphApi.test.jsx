import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/api/client', () => ({ apiRequest: vi.fn() }))

import { apiRequest } from '../../lib/api/client'
import { getGraphEdgesPage, GRAPH_EDGE_PAGE_SIZE } from './graphApi'

describe('Knowledge Graph edge API client', () => {
  beforeEach(() => vi.clearAllMocks())

  it('posts typed node keys and retains edges whose other endpoint is not loaded yet', async () => {
    const signal = new AbortController().signal
    apiRequest.mockResolvedValue({
      edges: [
        { id: 17, source: 'note:1', target: 'project:9', type: 'references', directed: true },
        { id: 'edge:18', source: 'note:1', target: 'project:9', type: 'references', directed: true },
      ],
      has_more: true,
      next_cursor: 'cursor-next',
      limit: 1,
    })

    const page = await getGraphEdgesPage({ nodeIds: ['note:1'], limit: 1, signal })

    expect(apiRequest).toHaveBeenCalledWith('/graph/edges/query', {
      method: 'POST',
      body: JSON.stringify({ node_ids: ['note:1'], limit: 1 }),
      signal,
    })
    expect(page).toEqual({
      edges: [
        { id: '17', source: 'note:1', target: 'project:9', type: 'references', directed: true },
        { id: 'edge:18', source: 'note:1', target: 'project:9', type: 'references', directed: true },
      ],
      hasMore: true,
      nextCursor: 'cursor-next',
      limit: 1,
    })
    expect(GRAPH_EDGE_PAGE_SIZE).toBe(500)
  })
})
