import { DurableObject } from 'cloudflare:workers'
import { RATE_LIMIT_SCOPE, type RateLimitKind, type RateLimitScope } from 'repotron-domain'

import { consumeRateLimit, limitFor, type RateLimitDecision } from './rate-limit.ts'

export class RateLimiter extends DurableObject<Record<string, unknown>> {
  async consume(kind: RateLimitKind, scope: RateLimitScope = RATE_LIMIT_SCOPE.client): Promise<RateLimitDecision> {
    return consumeRateLimit({
      store: {
        get: (key) => this.ctx.storage.get<number>(key),
        put: (key, value) => this.ctx.storage.put(key, value),
      },
      kind,
      now: Date.now(),
      limit: limitFor(scope, kind),
    })
  }
}
