import assert from 'node:assert/strict'
import test from 'node:test'
import { ApiError } from '../../lib/api/errors.js'
import { loginWithProfile } from './loginFlow.js'

const tokenResponse = { access_token: 'signed-token', token_type: 'Bearer' }

function makeFlow(loadProfile) {
  let storedToken = null
  let clearCount = 0

  return {
    getStoredToken: () => storedToken,
    getClearCount: () => clearCount,
    run: () => loginWithProfile({
      username: 'sample-user',
      password: 'provided-only-for-the-request',
      requestToken: async () => tokenResponse,
      loadProfile,
      storeToken: (token) => { storedToken = token },
      clearToken: () => {
        storedToken = null
        clearCount += 1
      },
    }),
  }
}

test('keeps the received token when profile loading fails with a network error', async () => {
  const flow = makeFlow(async () => {
    throw new ApiError('Network unavailable')
  })

  await assert.rejects(flow.run(), /Network unavailable/)
  assert.equal(flow.getStoredToken(), tokenResponse.access_token)
  assert.equal(flow.getClearCount(), 0)
})

test('keeps the received token when profile loading returns HTTP 503', async () => {
  const flow = makeFlow(async () => {
    throw new ApiError('Service unavailable', { status: 503 })
  })

  await assert.rejects(flow.run(), /Service unavailable/)
  assert.equal(flow.getStoredToken(), tokenResponse.access_token)
  assert.equal(flow.getClearCount(), 0)
})

test('clears the received token when profile loading returns HTTP 401', async () => {
  const flow = makeFlow(async () => {
    throw new ApiError('Invalid token', { status: 401 })
  })

  await assert.rejects(flow.run(), /Invalid token/)
  assert.equal(flow.getStoredToken(), null)
  assert.equal(flow.getClearCount(), 1)
})

test('does not mark login successful until the profile is loaded', async () => {
  const user = { username: 'sample-user', email: 'user@example.test' }
  const flow = makeFlow(async () => user)

  assert.deepEqual(await flow.run(), user)
  assert.equal(flow.getStoredToken(), tokenResponse.access_token)
  assert.equal(flow.getClearCount(), 0)
})
