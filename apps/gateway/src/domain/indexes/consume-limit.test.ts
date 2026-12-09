import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { RATE_LIMIT_KIND } from 'repotron-domain'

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
})
