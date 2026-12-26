import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { INDEX_STATUS } from 'repotron-domain'

import { gatewayStorage, type GatewayContext } from '../context.ts'
import { callMcpTool, MCP_TOOL } from './mcp-server.ts'
import { runMcpCall } from './mcp-call.ts'

const indexId = `9-${'a'.repeat(40)}`

describe('mcp tools', () => {
  it('when the read tool finds a ready index, then the result includes MCP content', async () => {
    const tool = await runTool(MCP_TOOL.readIndex, { indexId })

    assert.equal(tool.isError, false)
    assert.equal(tool.content[0]?.type, 'text')
    assert.equal(tool.content[0]?.text, INDEX_STATUS.ready)
    assert.equal(tool.index?.id, indexId)
    assert.equal(tool.structuredContent.answer, INDEX_STATUS.ready)
  })

  it('when the index id is missing, then the read tool returns the missing-index sentence', async () => {
    const tool = await runTool(MCP_TOOL.readIndex, { indexId: 'missing' })

    assert.equal(tool.isError, true)
    assert.equal(tool.answer, 'The index does not exist.')
    assert.equal(tool.index, null)
  })

  it('when the tool name is unknown, then the call is an error', async () => {
    const tool = await runTool('search_html', { indexId })

    assert.equal(tool.isError, true)
    assert.equal(tool.answer, 'The tool is unknown.')
  })
})

async function runTool(name: string, args: Record<string, unknown>) {
  return gatewayStorage.run(context(), () => runMcpCall('203.0.113.5', 'operator', () => callMcpTool({ name, args })))
}

function context(): GatewayContext {
  return {
    repositories: {
      repositoryIndexes: {
        get: async (id: string) => (id === indexId ? readyRow() : undefined),
        findNewestReady: async () => undefined,
      },
      githubRepositories: {
        get: async (id: string) => (id === '9' ? { id: '9', owner: 'owner', name: 'repo' } : undefined),
      },
    },
  } as unknown as GatewayContext
}

function readyRow() {
  return {
    id: indexId,
    repositoryId: '9',
    commitSha: 'a'.repeat(40),
    status: INDEX_STATUS.ready,
    failedStage: null,
    failureReason: null,
    fileCount: 1,
    chunkCount: 1,
    chunkTotal: 1,
    embeddingModelId: 'model',
    createdAt: 1,
    updatedAt: 1,
    readyAt: 1,
    lastQuestionAt: null,
  }
}
