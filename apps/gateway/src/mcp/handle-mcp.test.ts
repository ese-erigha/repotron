import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ERROR_CODE, RATE_LIMIT_KIND } from 'repotron-domain'

import { handleMcp } from './handle-mcp.ts'
import { MCP_TOOL } from './mcp-server.ts'

const gatewayEnv = {
  APP_ORIGIN: 'https://repotron.example',
  CLOUDFLARE_ACCOUNT_ID: 'account',
  AI_GATEWAY_ID: 'gateway',
  ANSWER_MODEL_ID: 'model',
  TURNSTILE_SECRET: 'turnstile',
  GITHUB_TOKEN: 'github',
  OPENROUTER_API_KEY: 'openrouter',
  CF_AIG_TOKEN: 'gateway-token',
  EVAL_TOKEN: 'eval-token',
  DB: {},
  MCP_TOKEN: 'operator-token',
  MCP_PUBLIC_TOKEN: 'public-token',
}

describe('handleMcp', () => {
  it('when both tokens are missing, then the route says the token is not set', async () => {
    const response = await handleMcp(new Request('https://gateway.example/mcp'), {}, { waitUntil() {} })
    const body = (await response.json()) as { error: { message: string } }

    assert.equal(response.status, 401)
    assert.equal(body.error.message, 'The MCP token is not set.')
  })

  it('when the public token lists tools without an accept header, then the route returns JSON', async () => {
    const limiter = recordingLimiter(true)
    const response = await postMcp(limiter.binding, 'public-token', 'tools/list')
    const body = (await response.json()) as { result: { tools: { name: string }[] } }

    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type')?.includes('application/json'), true)
    assert.deepEqual(
      body.result.tools.map((tool) => tool.name),
      [MCP_TOOL.startIndex, MCP_TOOL.readIndex, MCP_TOOL.ask],
    )
    assert.deepEqual(limiter.names, [])
  })

  it('when the public token calls a tool under the cap, then the shared bucket counts it', async () => {
    const limiter = recordingLimiter(true)
    const response = await postMcp(limiter.binding, 'public-token', 'tools/call')

    assert.equal(response.status, 200)
    assert.deepEqual(limiter.names, ['mcp-public'])
    assert.deepEqual(limiter.kinds, [RATE_LIMIT_KIND.question])
  })

  it('when the public token is over the hourly cap, then the response is 429', async () => {
    const limiter = recordingLimiter(false)
    const response = await postMcp(limiter.binding, 'public-token', 'tools/call')
    const body = (await response.json()) as { error: { code: string } }

    assert.equal(response.status, 429)
    assert.equal(body.error.code, ERROR_CODE.rateLimited)
    assert.equal(response.headers.get('Retry-After'), '60')
  })

  it('when the operator token calls a tool, then the public bucket is not used', async () => {
    const limiter = recordingLimiter(true)
    const response = await postMcp(limiter.binding, 'operator-token', 'tools/call')

    assert.equal(response.status, 200)
    assert.deepEqual(limiter.names, [])
  })

  it('when the request is not POST, then the route returns 405', async () => {
    const request = new Request('https://gateway.example/mcp', {
      headers: { Authorization: 'Bearer public-token' },
    })
    const response = await handleMcp(request, { ...gatewayEnv, RATE_LIMITER: recordingLimiter(true).binding }, { waitUntil() {} })

    assert.equal(response.status, 405)
  })
})

function postMcp(limiter: ReturnType<typeof recordingLimiter>['binding'], token: string, method: string) {
  const payload = JSON.stringify({ jsonrpc: '2.0', id: 1, method })
  const request = new Request('https://gateway.example/mcp', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: payload,
  })
  return handleMcp(request, { ...gatewayEnv, RATE_LIMITER: limiter }, { waitUntil() {} })
}

function recordingLimiter(allowed: boolean): {
  binding: { getByName(name: string): { consume(kind: string): Promise<{ allowed: true } | { allowed: false; retryAfterSeconds: number }> } }
  names: string[]
  kinds: string[]
} {
  const names: string[] = []
  const kinds: string[] = []
  return {
    names,
    kinds,
    binding: {
      getByName(name) {
        return {
          async consume(kind) {
            names.push(name)
            kinds.push(kind)
            if (!allowed) return { allowed: false, retryAfterSeconds: 60 }
            return { allowed: true }
          },
        }
      },
    },
  }
}
