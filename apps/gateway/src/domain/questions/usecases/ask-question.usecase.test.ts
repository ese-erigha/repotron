import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { INDEX_STATUS } from 'repotron-domain'

import { gatewayStorage, type GatewayContext } from '../../../context.ts'
import type { GatewayEnv } from '../../../env.ts'
import { RequestError } from '../../../http-error.ts'
import { askQuestion } from './ask-question.usecase.ts'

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

const indexRow = {
  id: '9-abc',
  repositoryId: '9',
  commitSha: 'abc',
  status: INDEX_STATUS.ready,
}

describe('askQuestion', () => {
  it('when the turnstile token is missing, then the question is refused before the rate limit', async () => {
    const calls = { n: 0 }
    await assert.rejects(
      () =>
        gatewayStorage.run(context({ calls, allowed: true }), () =>
          askQuestion({
            indexId: '9-abc',
            body: { question: 'Where?' },
            remoteIp: '203.0.113.5',
            evalToken: '',
            retrieval: '',
          }),
        ),
      (error: unknown) => error instanceof RequestError && error.status === 400,
    )
    assert.equal(calls.n, 0)
  })

  it('when the turnstile check fails, then the question is refused before the rate limit', async () => {
    const calls = { n: 0 }
    await assert.rejects(
      () =>
        gatewayStorage.run(context({ calls, allowed: true, turnstile: 'fail' }), () =>
          askQuestion({
            indexId: '9-abc',
            body: { question: 'Where?', turnstileToken: 'token' },
            remoteIp: '203.0.113.5',
            evalToken: '',
            retrieval: '',
          }),
        ),
      (error: unknown) => error instanceof RequestError && error.status === 403,
    )
    assert.equal(calls.n, 0)
  })

  it('when the eval token matches, then the question does not call the rate limit', async () => {
    const calls = { n: 0 }
    const stream = await gatewayStorage.run(context({ calls, allowed: true }), () =>
      askQuestion({
        indexId: '9-abc',
        body: { question: 'Where?' },
        remoteIp: '203.0.113.5',
        evalToken: 'eval-token',
        retrieval: '',
      }),
    )
    await new Response(stream).text()
    assert.equal(calls.n, 0)
  })

  it('when the eval token is absent and the question limit is full, then the question is refused', async () => {
    const calls = { n: 0 }
    await assert.rejects(
      () =>
        gatewayStorage.run(context({ calls, allowed: false }), () =>
          askQuestion({
            indexId: '9-abc',
            body: { question: 'Where?', turnstileToken: 'token' },
            remoteIp: '203.0.113.5',
            evalToken: '',
            retrieval: 'bm25',
          }),
        ),
      (error: unknown) => error instanceof RequestError && error.status === 429,
    )
    assert.equal(calls.n, 1)
  })

  it('when retrieval is omitted, then the question searches vectors and keywords', async () => {
    const keyword = { indexId: '', match: '' }
    let vectorQueries = 0
    const stream = await gatewayStorage.run(
      context({
        calls: { n: 0 },
        allowed: true,
        keyword,
        onVectorQuery: () => {
          vectorQueries += 1
        },
      }),
      () =>
        askQuestion({
          indexId: '9-abc',
          body: { question: 'Where is getUserById?', turnstileToken: 'token' },
          remoteIp: '203.0.113.5',
          evalToken: '',
          retrieval: '',
        }),
    )
    await new Response(stream).text()

    assert.equal(keyword.indexId, '9-abc')
    assert.equal(vectorQueries, 1)
  })

  it('when the eval token matches and retrieval is bm25, then the keyword query binds the index id', async () => {
    const keyword = { indexId: '', match: '' }
    let vectorQueries = 0
    const stream = await gatewayStorage.run(
      context({
        calls: { n: 0 },
        allowed: true,
        keyword,
        onVectorQuery: () => {
          vectorQueries += 1
        },
      }),
      () =>
        askQuestion({
          indexId: '9-abc',
          body: { question: 'Where is getUserById?' },
          remoteIp: '203.0.113.5',
          evalToken: 'eval-token',
          retrieval: 'bm25',
        }),
    )
    await new Response(stream).text()

    assert.equal(keyword.indexId, '9-abc')
    assert.equal(keyword.match.includes('9-abc'), false)
    assert.equal(keyword.match.includes('"getUserById"'), true)
    assert.equal(vectorQueries, 0)
  })

  it('when the question asks what the project is, then the retrieval includes the readme', async () => {
    const stream = await gatewayStorage.run(
      context({ calls: { n: 0 }, allowed: true, readme: true }),
      () =>
        askQuestion({
          indexId: '9-abc',
          body: { question: 'What is Flask?', turnstileToken: 'token' },
          remoteIp: '203.0.113.5',
          evalToken: 'eval-token',
          retrieval: '',
        }),
    )
    const text = await new Response(stream).text()

    assert.equal(text.includes('"path":"README.md"'), true)
  })

  it('when the root readme is missing, then the package readme is returned as README.md', async () => {
    const stream = await gatewayStorage.run(
      context({ calls: { n: 0 }, allowed: true, nestedReadme: true, repositoryName: 'zod' }),
      () =>
        askQuestion({
          indexId: '9-abc',
          body: { question: 'What is Zod?', turnstileToken: 'token' },
          remoteIp: '203.0.113.5',
          evalToken: 'eval-token',
          retrieval: '',
        }),
    )
    const text = await new Response(stream).text()

    assert.equal(text.includes('"path":"README.md"'), true)
    assert.equal(text.includes('Zod is a validation library.'), true)
    assert.equal(text.includes('Zod perftesting'), false)
  })

  it('when the question asks for a policy, then the readme is not loaded', async () => {
    const readmeCalls = { n: 0 }
    const stream = await gatewayStorage.run(
      context({ calls: { n: 0 }, allowed: true, readmeCalls }),
      () =>
        askQuestion({
          indexId: '9-abc',
          body: { question: 'What is the refund policy?', turnstileToken: 'token' },
          remoteIp: '203.0.113.5',
          evalToken: 'eval-token',
          retrieval: '',
        }),
    )
    await new Response(stream).text()

    assert.equal(readmeCalls.n, 0)
  })

  it('when the eval token matches and retrieval is hybrid, then the question searches vectors and keywords', async () => {
    const keyword = { indexId: '', match: '' }
    let vectorQueries = 0
    const stream = await gatewayStorage.run(
      context({
        calls: { n: 0 },
        allowed: true,
        keyword,
        onVectorQuery: () => {
          vectorQueries += 1
        },
      }),
      () =>
        askQuestion({
          indexId: '9-abc',
          body: { question: 'Where is getUserById?' },
          remoteIp: '203.0.113.5',
          evalToken: 'eval-token',
          retrieval: 'hybrid',
        }),
    )
    await new Response(stream).text()

    assert.equal(keyword.indexId, '9-abc')
    assert.equal(vectorQueries, 1)
  })
})

function context(input: {
  calls: { n: number }
  allowed: boolean
  turnstile?: 'fail'
  keyword?: { indexId: string; match: string }
  onVectorQuery?: () => void
  readme?: boolean
  nestedReadme?: boolean
  repositoryName?: string
  readmeCalls?: { n: number }
}): GatewayContext {
  globalThis.fetch = (async (url: string | URL) => {
    if (String(url).includes('siteverify')) return Response.json({ success: input.turnstile !== 'fail' })
    return Response.json({ data: [{ embedding: [0.1], index: 0 }] })
  }) as typeof fetch
  return {
    config,
    repositories: {
      repositoryIndexes: {
        get: async () => indexRow,
        recordQuestion: async () => undefined,
      },
      githubRepositories: { get: async () => ({ id: '9', owner: 'owner', name: input.repositoryName ?? 'repo' }) },
      sourceChunks: {
        listByIds: async () => [],
        listByPath: async () => {
          if (input.readmeCalls) input.readmeCalls.n += 1
          if (!input.readme) return []
          return [
            {
              id: 'readme-1',
              indexId: '9-abc',
              seq: 0,
              path: 'README.md',
              language: 'markdown',
              symbol: 'Flask',
              kind: 'heading',
              startLine: 3,
              endLine: 19,
              content: 'Flask is a web framework.',
              identifiers: '',
            },
          ]
        },
        listNestedReadmes: async () => {
          if (!input.nestedReadme) return []
          return [
            {
              id: 'tsc-readme',
              indexId: '9-abc',
              seq: 0,
              path: 'packages/tsc/README.md',
              language: 'markdown',
              symbol: 'Zod perftesting',
              kind: 'heading',
              startLine: 1,
              endLine: 7,
              content: 'Zod perftesting',
              identifiers: '',
            },
            {
              id: 'nested-readme',
              indexId: '9-abc',
              seq: 1,
              path: 'packages/zod/README.md',
              language: 'markdown',
              symbol: 'Zod',
              kind: 'heading',
              startLine: 39,
              endLine: 63,
              content: 'Zod is a validation library.',
              identifiers: '',
            },
          ]
        },
        listIdsByKeyword: async (query: { indexId: string; match: string }) => {
          if (input.keyword) {
            input.keyword.indexId = query.indexId
            input.keyword.match = query.match
          }
          return []
        },
      },
      answeredQuestions: { insert: async () => undefined },
    },
    vectors: {
      query: async () => {
        input.onVectorQuery?.()
        return { matches: [] }
      },
    },
    ai: { run: async () => ({ data: [{ embedding: [0.1] }] }) },
    rateLimiter: {
      getByName: () => ({
        consume: async () => {
          input.calls.n += 1
          return input.allowed ? { allowed: true } : { allowed: false, retryAfterSeconds: 60 }
        },
      }),
    },
    execution: { waitUntil() {} },
  } as unknown as GatewayContext
}
