import { citationSchema, ERROR_CODE, indexViewSchema, QUESTION_MAX_CHARS, type Citation, type IndexView } from 'repotron-domain'
import { z } from 'zod'

import { log } from 'log'

import { readIndex } from '../domain/indexes/usecases/read-index.usecase.ts'
import { startPublicIndex } from '../domain/indexes/usecases/request-index.usecase.ts'
import { askQuestion } from '../domain/questions/usecases/ask-question.usecase.ts'
import { RequestError } from '../http-error.ts'
import { collectAnswer } from './collect-answer.ts'
import { mcpRemoteIp } from './mcp-call.ts'

export const MCP_TOOL = {
  startIndex: 'start_index',
  readIndex: 'read_index',
  ask: 'ask',
} as const

export type McpToolResult = {
  answer: string
  index: IndexView | null
  questionId: string | null
  citations: Citation[]
}

export type McpCallResult = McpToolResult & {
  content: { type: 'text'; text: string }[]
  structuredContent: McpToolResult
  isError: boolean
}

const NO_CITATIONS: Citation[] = []
const askResultSchema = z.object({
  questionId: z.string(),
  answer: z.string(),
  citations: z.array(citationSchema),
})

export async function dispatchMcp(input: {
  id: unknown
  method: string
  params: unknown
}): Promise<Record<string, unknown>> {
  if (input.method === 'initialize') return rpcResult(input.id, serverInfo())
  if (input.method === 'tools/list') return rpcResult(input.id, toolList())
  if (input.method !== 'tools/call') return rpcError(input.id, -32601, 'The method is unknown.')
  const params = asRecord(input.params)
  const result = await callMcpTool({
    name: textField(params, 'name'),
    args: asRecord(params.arguments),
  })
  return rpcResult(input.id, result)
}

export async function callMcpTool(input: { name: string; args: Record<string, unknown> }): Promise<McpCallResult> {
  if (input.name === MCP_TOOL.startIndex) return startIndex(input.args)
  if (input.name === MCP_TOOL.readIndex) return readOneIndex(input.args)
  if (input.name === MCP_TOOL.ask) return askOneQuestion(input.args)
  return wrap(stopResult('The tool is unknown.'), true)
}

async function startIndex(args: Record<string, unknown>): Promise<McpCallResult> {
  const url = textField(args, 'url')
  if (url === '') return wrap(stopResult('The repository link is invalid.'), true)
  return runTool(async () => {
    const result = await startPublicIndex({ url, remoteIp: mcpRemoteIp() })
    return indexResult(result.index)
  })
}

async function readOneIndex(args: Record<string, unknown>): Promise<McpCallResult> {
  const indexId = textField(args, 'indexId')
  if (indexId === '') return wrap(stopResult('The index does not exist.'), true)
  return runTool(async () => indexResult(await readIndex(indexId)))
}

async function askOneQuestion(args: Record<string, unknown>): Promise<McpCallResult> {
  const indexId = textField(args, 'indexId')
  const question = textField(args, 'question')
  if (indexId === '' || question === '' || question.length > QUESTION_MAX_CHARS) {
    return wrap(stopResult('The request is invalid.'), true)
  }
  return runTool(async () => {
    const stream = await askQuestion({
      indexId,
      body: { question },
      remoteIp: mcpRemoteIp(),
      evalToken: '',
      retrieval: '',
    })
    const collected = askResultSchema.parse(collectAnswer(await new Response(stream).text()))
    return {
      answer: collected.answer,
      index: null,
      questionId: collected.questionId,
      citations: collected.citations,
    }
  })
}

async function runTool(run: () => Promise<McpToolResult>): Promise<McpCallResult> {
  try {
    return wrap(await run())
  } catch (error) {
    if (!(error instanceof RequestError)) log.error('mcp_tool_failed', error)
    const message = error instanceof RequestError ? error.message : 'Something went wrong.'
    return wrap(stopResult(message), true)
  }
}

function indexResult(index: IndexView): McpToolResult {
  const view = indexViewSchema.parse(index)
  return {
    answer: view.status,
    index: view,
    questionId: null,
    citations: NO_CITATIONS,
  }
}

function stopResult(answer: string): McpToolResult {
  return {
    answer,
    index: null,
    questionId: null,
    citations: NO_CITATIONS,
  }
}

function wrap(result: McpToolResult, isError = false): McpCallResult {
  return {
    ...result,
    content: [{ type: 'text', text: result.answer }],
    structuredContent: result,
    isError,
  }
}

function serverInfo(): Record<string, unknown> {
  const info = { name: 'repotron', version: '1' }
  const capabilities = { tools: {} }
  return { protocolVersion: '2024-11-05', capabilities, serverInfo: info }
}

function toolList(): Record<string, unknown> {
  const tools = [
    toolSpec(MCP_TOOL.startIndex, { url: { type: 'string' } }, ['url']),
    toolSpec(MCP_TOOL.readIndex, { indexId: { type: 'string' } }, ['indexId']),
    toolSpec(MCP_TOOL.ask, { indexId: { type: 'string' }, question: { type: 'string' } }, ['indexId', 'question']),
  ]
  return { tools }
}

function toolSpec(
  name: string,
  properties: Record<string, { type: string }>,
  required: string[],
): Record<string, unknown> {
  const schema = { type: 'object', properties, required }
  return { name, inputSchema: schema }
}

function rpcResult(id: unknown, result: unknown): Record<string, unknown> {
  return { jsonrpc: '2.0', id, result }
}

function rpcError(id: unknown, code: number, message: string): Record<string, unknown> {
  return { jsonrpc: '2.0', id, error: { code, message } }
}

export async function readRpc(request: Request): Promise<{ id: unknown; method: string; params: unknown }> {
  try {
    const body = asRecord(await request.json())
    return { id: body.id ?? null, method: textField(body, 'method'), params: body.params }
  } catch {
    throw new RequestError(400, ERROR_CODE.validationFailed, 'The request is invalid.')
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return {}
  return value as Record<string, unknown>
}

function textField(record: Record<string, unknown>, name: string): string {
  const value = record[name]
  return typeof value === 'string' ? value : ''
}
