import { ERROR_CODE, RATE_LIMIT_KIND, type RateLimitKind } from 'repotron-domain'

import { gatewayContext, gatewayStorage } from '../context.ts'
import { RequestError } from '../http-error.ts'
import type { RateLimitDecision } from '../rate-limit.ts'
import { MCP_ACCESS, readMcpAccess } from './mcp-auth.ts'
import { runMcpCall } from './mcp-call.ts'
import { dispatchMcp, readRpc } from './mcp-server.ts'

const MCP_PATH = '/mcp'
const MCP_PUBLIC_BUCKET = 'mcp-public'
const TOOL_CALL = 'tools/call'

type WorkerContext = { waitUntil(promise: Promise<unknown>): void }

type RateLimiterBinding = {
  getByName(name: string): { consume(kind: RateLimitKind): Promise<RateLimitDecision> }
}

export function isMcpPath(pathname: string): boolean {
  return pathname === MCP_PATH
}

/** Serves the agent tools. A bad token returns 401 and does not touch the database. */
export async function handleMcp(request: Request, env: unknown, ctx: WorkerContext): Promise<Response> {
  try {
    const access = readMcpAccess(request.headers.get('Authorization'), env)
    if (request.method !== 'POST') return methodNotAllowed()
    const payload = await readRpc(request)
    if (access === MCP_ACCESS.public && payload.method === TOOL_CALL) await consumePublicToolCall(env)
    const remoteIp = request.headers.get('CF-Connecting-IP') ?? ''
    const source = env as Record<string, unknown>
    const body = await gatewayStorage.run(gatewayContext(source, ctx), () =>
      runMcpCall(remoteIp, access, () => dispatchMcp(payload)),
    )
    return Response.json(body)
  } catch (error) {
    if (error instanceof RequestError) return mcpError(error)
    throw error
  }
}

async function consumePublicToolCall(env: unknown): Promise<void> {
  const decision = await readRateLimiter(env).getByName(MCP_PUBLIC_BUCKET).consume(RATE_LIMIT_KIND.question)
  if (decision.allowed) return
  throw new RequestError(429, ERROR_CODE.rateLimited, 'The hourly limit is reached.', decision.retryAfterSeconds)
}

function readRateLimiter(env: unknown): RateLimiterBinding {
  if (typeof env !== 'object' || env === null || !('RATE_LIMITER' in env)) {
    throw new RequestError(500, ERROR_CODE.internal, 'Something went wrong.')
  }
  return (env as { RATE_LIMITER: RateLimiterBinding }).RATE_LIMITER
}

function methodNotAllowed(): Response {
  const body = { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null }
  return Response.json(body, { status: 405 })
}

function mcpError(error: RequestError): Response {
  const headers = new Headers({ 'content-type': 'application/json' })
  if (error.retryAfterSeconds !== undefined) headers.set('Retry-After', String(error.retryAfterSeconds))
  const body = JSON.stringify({ error: { code: error.code, message: error.message } })
  return new Response(body, { status: error.status, headers })
}
