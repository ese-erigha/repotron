import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  GLOBAL_INDEX_REQUESTS_PER_HOUR,
  GLOBAL_QUESTIONS_PER_HOUR,
  INDEX_REQUESTS_PER_HOUR,
  QUESTIONS_PER_HOUR,
  RATE_LIMIT_KIND,
  RATE_LIMIT_SCOPE,
  RATE_LIMIT_WINDOW_MS,
} from 'repotron-domain'

import { consumeRateLimit, limitFor, type CountStore } from './rate-limit.ts'

describe('consumeRateLimit', () => {
  it('when the RateLimiter has already counted 5 index requests this hour, then the sixth is refused', async () => {
    const store = memoryStore()
    const now = Date.parse('2026-01-01T00:10:00.000Z')
    for (let count = 0; count < 5; count += 1) {
      const decision = await consumeRateLimit({ store, kind: RATE_LIMIT_KIND.index, now })
      assert.equal(decision.allowed, true)
    }
    const refused = await consumeRateLimit({ store, kind: RATE_LIMIT_KIND.index, now })
    assert.equal(refused.allowed, false)
    if (!refused.allowed) assert.equal(refused.retryAfterSeconds, 50 * 60)
  })

  it('when the hourly question limit is already reached, then the next question is refused', async () => {
    const store = memoryStore()
    const now = Date.parse('2026-01-01T00:10:00.000Z')
    const windowStart = now - (now % RATE_LIMIT_WINDOW_MS)
    await store.put(`${RATE_LIMIT_KIND.question}:${windowStart}`, QUESTIONS_PER_HOUR)
    const refused = await consumeRateLimit({ store, kind: RATE_LIMIT_KIND.question, now })
    assert.equal(refused.allowed, false)
  })

  it('when a scope is chosen, then the cap matches that scope', () => {
    assert.equal(limitFor(RATE_LIMIT_SCOPE.global, RATE_LIMIT_KIND.index), GLOBAL_INDEX_REQUESTS_PER_HOUR)
    assert.equal(limitFor(RATE_LIMIT_SCOPE.global, RATE_LIMIT_KIND.question), GLOBAL_QUESTIONS_PER_HOUR)
    assert.equal(limitFor(RATE_LIMIT_SCOPE.client, RATE_LIMIT_KIND.index), INDEX_REQUESTS_PER_HOUR)
  })
})

function memoryStore(): CountStore {
  const values = new Map<string, number>()
  return {
    async get(key) {
      return values.get(key)
    },
    async put(key, value) {
      values.set(key, value)
    },
  }
}
