import {
  GLOBAL_INDEX_REQUESTS_PER_HOUR,
  GLOBAL_QUESTIONS_PER_HOUR,
  INDEX_REQUESTS_PER_HOUR,
  QUESTIONS_PER_HOUR,
  RATE_LIMIT_KIND,
  RATE_LIMIT_SCOPE,
  RATE_LIMIT_WINDOW_MS,
  type RateLimitKind,
  type RateLimitScope,
} from 'repotron-domain'

export type CountStore = {
  get(key: string): Promise<number | undefined>
  put(key: string, value: number): Promise<void>
}

export type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number }

export function limitFor(scope: RateLimitScope, kind: RateLimitKind): number {
  if (scope === RATE_LIMIT_SCOPE.global && kind === RATE_LIMIT_KIND.index) return GLOBAL_INDEX_REQUESTS_PER_HOUR
  if (scope === RATE_LIMIT_SCOPE.global) return GLOBAL_QUESTIONS_PER_HOUR
  if (kind === RATE_LIMIT_KIND.index) return INDEX_REQUESTS_PER_HOUR
  return QUESTIONS_PER_HOUR
}

export async function consumeRateLimit(input: {
  store: CountStore
  kind: RateLimitKind
  now: number
  limit?: number
}): Promise<RateLimitDecision> {
  const windowStart = input.now - (input.now % RATE_LIMIT_WINDOW_MS)
  const count = (await input.store.get(`${input.kind}:${windowStart}`)) ?? 0
  const limit = input.limit ?? limitFor(RATE_LIMIT_SCOPE.client, input.kind)
  if (count >= limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((windowStart + RATE_LIMIT_WINDOW_MS - input.now) / 1000))
    return { allowed: false, retryAfterSeconds }
  }
  await input.store.put(`${input.kind}:${windowStart}`, count + 1)
  return { allowed: true }
}
