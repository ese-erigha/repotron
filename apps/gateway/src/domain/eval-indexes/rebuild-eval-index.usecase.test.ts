import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ERROR_CODE, INDEX_STATUS } from 'repotron-domain'

import type { GatewayEnv } from '../../env.ts'
import { gatewayStorage, type GatewayContext } from '../../context.ts'
import { RequestError } from '../../http-error.ts'
import { rebuildEvalIndex } from './usecases/rebuild-eval-index.usecase.ts'

const config = {
  APP_ORIGIN: 'https://repotron.example',
  CLOUDFLARE_ACCOUNT_ID: 'account',
  AI_GATEWAY_ID: 'gateway',
  ANSWER_MODEL_ID: 'model',
  TURNSTILE_SECRET: 'turnstile',
  GITHUB_TOKEN: 'github',
  OPENROUTER_API_KEY: 'openrouter',
  CF_AIG_TOKEN: 'gateway-token',
  EVAL_TOKEN: 'eval-token',
} satisfies GatewayEnv

const COMMIT = 'a'.repeat(40)
const INDEX_ID = `9-${COMMIT}`

describe('rebuildEvalIndex', () => {
  it('when the eval token is missing, then the rebuild is refused', async () => {
    await assert.rejects(
      () => run({ evalToken: '' }),
      (error: unknown) => error instanceof RequestError && error.code === ERROR_CODE.unauthorized,
    )
  })

  it('when the fixture index is missing, then the rebuild writes a queued row', async () => {
    const written: string[] = []
    const result = await run({ written })
    assert.equal(result.status, 201)
    assert.deepEqual(written, [INDEX_ID])
  })

  it('when the fixture index is ready, then the rebuild starts a deletion', async () => {
    const deleted: string[] = []
    const result = await run({ existingStatus: INDEX_STATUS.ready, deleted })
    assert.equal(result.status, 200)
    assert.equal(deleted.length, 1)
    assert.equal(deleted[0]?.startsWith('eval-del-'), true)
  })

  it('when the fixture index is missing, then the workflow instance id is not the index id', async () => {
    const created: string[] = []
    const result = await run({ created })
    assert.equal(result.status, 201)
    assert.equal(created.length, 1)
    assert.equal(created[0]?.startsWith(`${INDEX_ID}-`), true)
    assert.notEqual(created[0], INDEX_ID)
  })

  it('when the indexing instance already exists, then the rebuild restarts that instance', async () => {
    const restarted: string[] = []
    const result = await run({ restarted, createError: new Error('instance already exists') })
    assert.equal(result.status, 201)
    assert.equal(restarted.length, 1)
    assert.equal(restarted[0]?.startsWith(`${INDEX_ID}-`), true)
  })
})

type RunInput = {
  evalToken?: string
  written?: string[]
  created?: string[]
  deleted?: string[]
  restarted?: string[]
  existingStatus?: string
  createError?: Error
}

async function run(input: RunInput) {
  const original = globalThis.fetch
  globalThis.fetch = fetchQueue([
    json({ id: 9, private: false, size: 1, name: 'mitt', default_branch: 'main', owner: { login: 'developit' } }),
    json({ sha: COMMIT }),
    json({ truncated: false, tree: [{ type: 'blob' }] }),
  ])
  try {
    return await gatewayStorage.run(context(input), () =>
      rebuildEvalIndex({
        url: 'https://github.com/developit/mitt',
        commitSha: COMMIT,
        evalToken: input.evalToken ?? 'eval-token',
      }),
    )
  } finally {
    globalThis.fetch = original
  }
}

function context(input: RunInput): GatewayContext {
  const rows = new Map<string, Record<string, unknown>>()
  if (input.existingStatus) {
    rows.set(INDEX_ID, indexRow(input.existingStatus))
  }
  return {
    config,
    repositories: {
      repositoryIndexes: {
        get: async (id: string) => rows.get(id),
        insertQueued: async (row: { id: string; repositoryId: string; commitSha: string }) => {
          input.written?.push(row.id)
          rows.set(row.id, { ...indexRow(INDEX_STATUS.queued), ...row })
        },
        findNewestReady: async () => undefined,
        markFailed: async () => undefined,
      },
      githubRepositories: {
        upsert: async () => undefined,
        get: async () => ({ id: '9', owner: 'developit', name: 'mitt' }),
      },
    },
    repositoryIndexing: {
      create: async (instance: { id: string }) => {
        input.created?.push(instance.id)
        if (input.createError) throw input.createError
      },
      get: (id: string) => ({
        restart: async () => {
          input.restarted?.push(id)
        },
      }),
    },
    indexDeletion: {
      create: async (instance: { id: string }) => {
        input.deleted?.push(instance.id)
        const row = rows.get(INDEX_ID)
        if (row) row.status = INDEX_STATUS.deleting
      },
    },
    execution: { waitUntil() {} },
  } as unknown as GatewayContext
}

function indexRow(status: string): Record<string, unknown> {
  return {
    id: INDEX_ID,
    repositoryId: '9',
    commitSha: COMMIT,
    status,
    failedStage: null,
    failureReason: null,
    fileCount: 1,
    chunkCount: 1,
    embeddingModelId: 'model',
    createdAt: 1,
    updatedAt: 1,
    readyAt: 1,
    lastQuestionAt: null,
  }
}

function fetchQueue(responses: Response[]): typeof fetch {
  const pending = [...responses]
  return (async () => {
    const response = pending.shift()
    if (!response) throw new Error('Unexpected fetch.')
    return response
  }) as typeof fetch
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status })
}
