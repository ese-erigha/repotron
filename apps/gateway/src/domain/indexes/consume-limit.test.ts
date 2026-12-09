import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  RATE_LIMIT_BUCKET,
  RATE_LIMIT_KIND,
  RATE_LIMIT_SCOPE,
  type RateLimitKind,
  type RateLimitScope,
} from 'repotron-domain'

import { gatewayStorage, type GatewayContext } from '../../context.ts'
import { RequestError } from '../../http-error.ts'
import { MCP_ACCESS } from '../../mcp/mcp-auth.ts'
import { runMcpCall } from '../../mcp/mcp-call.ts'
import { consumeLimit } from './consume-limit.ts'

describe('consumeLimit', () => {
  it('when a public MCP call checks the IP cap, then the IP cap is skipped', async () => {
    await runMcpCall('203.0.113.5', MCP_ACCESS.public, async () => {
      await consumeLimit(RATE_LIMIT_KIND.question, '')
    })
  })

  it('when the caller address is missing, then the cap check is rejected', async () => {
    await assert.rejects(consumeLimit(RATE_LIMIT_KIND.question, ''), RequestError)
  })

  it('when a browser call is under both caps, then the IP bucket and the site bucket are both counted', async () => {
    const names: string[] = []
    const scopes: RateLimitScope[] = []
    await gatewayStorage.run(context(names, scopes, true), () => consumeLimit(RATE_LIMIT_KIND.index, '203.0.113.5'))
    assert.deepEqual(names, ['203.0.113.5', RATE_LIMIT_BUCKET.global])
    assert.deepEqual(scopes, [RATE_LIMIT_SCOPE.client, RATE_LIMIT_SCOPE.global])
  })

  it('when the IP cap is full, then the site bucket is not counted', async () => {
    const names: string[] = []
    await assert.rejects(
      () => gatewayStorage.run(context(names, [], false), () => consumeLimit(RATE_LIMIT_KIND.question, '203.0.113.5')),
      (error: unknown) => error instanceof RequestError && error.status === 429,
    )
    assert.deepEqual(names, ['203.0.113.5'])
  })
})

function context(names: string[], scopes: RateLimitScope[], allowed: boolean): GatewayContext {
  return {
    rateLimiter: {
      getByName: (name: string) => ({
        consume: async (_kind: RateLimitKind, scope?: RateLimitScope) => {
          names.push(name)
          if (scope !== undefined) scopes.push(scope)
          return allowed ? { allowed: true } : { allowed: false, retryAfterSeconds: 60 }
        },
      }),
    },
  } as unknown as GatewayContext
}
