import { AsyncLocalStorage } from 'node:async_hooks'

import { MCP_ACCESS, type McpAccess } from './mcp-auth.ts'

const callStorage = new AsyncLocalStorage<{ remoteIp: string; access: McpAccess }>()

export function runMcpCall<T>(remoteIp: string, access: McpAccess, run: () => T): T {
  return callStorage.run({ remoteIp, access }, run)
}

export function mcpRemoteIp(): string {
  return callStorage.getStore()?.remoteIp ?? ''
}

export function isMcpCall(): boolean {
  return callStorage.getStore() !== undefined
}

export function isPublicMcpCall(): boolean {
  return callStorage.getStore()?.access === MCP_ACCESS.public
}
