import {
  ERROR_CODE,
  RATE_LIMIT_BUCKET,
  RATE_LIMIT_KIND,
  RATE_LIMIT_SCOPE,
  type RateLimitKind,
  type RateLimitScope,
} from 'repotron-domain'

import { getRateLimiter } from '../../context.ts'
import { RequestError } from '../../http-error.ts'
import { isPublicMcpCall } from '../../mcp/mcp-call.ts'

export async function consumeLimit(kind: RateLimitKind, remoteIp: string): Promise<void> {
  if (isPublicMcpCall()) return
  if (remoteIp === '') throw new RequestError(400, ERROR_CODE.validationFailed, 'The client address is missing.')
  await consumeBucket(remoteIp, kind, RATE_LIMIT_SCOPE.client)
  await consumeBucket(RATE_LIMIT_BUCKET.global, kind, RATE_LIMIT_SCOPE.global)
}

async function consumeBucket(name: string, kind: RateLimitKind, scope: RateLimitScope): Promise<void> {
  const decision = await getRateLimiter().getByName(name).consume(kind, scope)
  if (decision.allowed) return
  throw new RequestError(429, ERROR_CODE.rateLimited, 'The hourly limit is reached.', decision.retryAfterSeconds)
}

export { RATE_LIMIT_KIND }
