import { createMcpHandler } from 'agents/mcp/server'
import { ERROR_CODE, RATE_LIMIT_KIND, type RateLimitKind } from 'repotron-domain'

import { gatewayContext, gatewayStorage } from '../context.ts'
import { RequestError } from '../http-error.ts'
import type { RateLimitDecision } from '../rate-limit.ts'
import { MCP_ACCESS, readMcpAccess } from './mcp-auth.ts'
import { runMcpCall } from './mcp-call.ts'
import { createRepotronServer } from './mcp-server.ts'

const MCP_PATH = '/mcp'
const MCP_PUBLIC_BUCKET = 'mcp-public'
const TOOL_CALL = 'tools/call'

type WorkerContext = { waitUntil(promise: Promise<unknown>): void }

type RateLimiterBinding = {
  getByName(name: string): { consume(kind: RateLimitKind): Promise<RateLimitDecision> }
}

const mcpHandler = createMcpHandler(createRepotronServer, {
  route: MCP_PATH,
  corsOptions: false,
})

export function isMcpPath(pathname: string): boolean {
  return pathname === MCP_PATH
}

/** Serves the agent tools. A bad token returns 401 and does not touch the database. */
export async function handleMcp(request: Request, env: unknown, ctx: WorkerContext): Promise<Response> {
  try {
    const access = readMcpAccess(request.headers.get('Authorization'), env)
    if (access === MCP_ACCESS.public && (await isToolCall(request))) await consumePublicToolCall(env)
    const remoteIp = request.headers.get('CF-Connecting-IP') ?? ''
    const source = env as Record<string, unknown>
    return gatewayStorage.run(gatewayContext(source, ctx), () =>
      runMcpCall(remoteIp, access, () => mcpHandler(request, env, ctx)),
    )
  } catch (error) {
    if (error instanceof RequestError) return mcpError(error)
    throw error
  }
}

async function isToolCall(request: Request): Promise<boolean> {
  if (request.method !== 'POST') return false
  try {
    const body: unknown = await request.clone().json()
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return false
    return 'method' in body && body.method === TOOL_CALL
  } catch {
    return false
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

function mcpError(error: RequestError): Response {
  const headers = new Headers({ 'content-type': 'application/json' })
  if (error.retryAfterSeconds !== undefined) headers.set('Retry-After', String(error.retryAfterSeconds))
  const body = JSON.stringify({ error: { code: error.code, message: error.message } })
  return new Response(body, { status: error.status, headers })
}
