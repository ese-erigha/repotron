import { ERROR_CODE } from 'repotron-domain'

import { RequestError } from '../http-error.ts'

const BEARER = 'Bearer '
const TOKEN_MISSING = 'The MCP token is not set.'
const TOKEN_WRONG = 'The MCP token is wrong.'

export const MCP_ACCESS = {
  operator: 'operator',
  public: 'public',
} as const

export type McpAccess = (typeof MCP_ACCESS)[keyof typeof MCP_ACCESS]

/** Accepts the operator token or the public token. A missing pair rejects the call. */
export function readMcpAccess(authorization: string | null, env: unknown): McpAccess {
  const operator = readSecret(env, 'MCP_TOKEN')
  const publicToken = readSecret(env, 'MCP_PUBLIC_TOKEN')
  if (operator === '' && publicToken === '') {
    throw new RequestError(401, ERROR_CODE.unauthorized, TOKEN_MISSING)
  }
  if (operator !== '' && tokensMatch(authorization, operator)) return MCP_ACCESS.operator
  if (publicToken !== '' && tokensMatch(authorization, publicToken)) return MCP_ACCESS.public
  throw new RequestError(401, ERROR_CODE.unauthorized, TOKEN_WRONG)
}

function readSecret(env: unknown, name: string): string {
  if (typeof env !== 'object' || env === null || !(name in env)) return ''
  const value = (env as Record<string, unknown>)[name]
  return typeof value === 'string' ? value : ''
}

function tokensMatch(authorization: string | null, secret: string): boolean {
  if (authorization === null || !authorization.startsWith(BEARER)) return false
  const token = authorization.slice(BEARER.length)
  if (token.length !== secret.length) return false
  let mismatch = 0
  for (let index = 0; index < token.length; index += 1) {
    mismatch |= token.charCodeAt(index) ^ secret.charCodeAt(index)
  }
  return mismatch === 0
}
