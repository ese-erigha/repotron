import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { EMBEDDING_MODEL_ID } from 'repotron-domain'

import type { RepotronDatabase } from './create-database.ts'
import { RepotronRepositories } from './repositories/index.ts'
import * as schema from './schema/index.ts'
import type { NewSourceChunkRecord } from './schema/source-chunks.ts'

const DAY_MS = 24 * 60 * 60 * 1000

function openRepositories(): RepotronRepositories {
  const sqlite = new Database(':memory:')
  sqlite.pragma('foreign_keys = ON')
  const directory = new URL('../../../infra/migrations/', import.meta.url)
  const files = readdirSync(directory).filter((name) => name.endsWith('.sql')).sort()
  for (const name of files) sqlite.exec(readFileSync(new URL(name, directory), 'utf8'))
  const database = drizzle(sqlite, { schema })
  const batchDatabase = Object.assign(database, {
    async batch(statements: readonly PromiseLike<unknown>[]): Promise<void> {
      for (const statement of statements) await statement
    },
  })
  return new RepotronRepositories(batchDatabase as unknown as RepotronDatabase)
}

function chunk(id: string, seq: number): NewSourceChunkRecord {
  return {
    id,
    indexId: '9-abc',
    seq,
    path: 'src/app.py',
    language: 'python',
    symbol: 'main',
    kind: 'function',
    startLine: 1,
    endLine: 3,
    content: 'def main():\n    return 1\n',
    identifiers: 'main',
  }
}

describe('repositories', () => {
  it('when a repository is indexed again after a rename, then the id stays and the name changes', async () => {
    const repositories = openRepositories()
    await repositories.githubRepositories.upsert({
      id: '9',
      owner: 'owner',
      name: 'old',
      defaultBranch: 'main',
      now: 1,
    })
    await repositories.githubRepositories.upsert({
      id: '9',
      owner: 'owner',
      name: 'new',
      defaultBranch: 'main',
      now: 2,
    })
    const row = await repositories.githubRepositories.get('9')
    assert.equal(row?.name, 'new')
    assert.equal(row?.createdAt, 1)
  })

  it('when a batch is stored twice, then the second store writes no second chunk row', async () => {
    const repositories = openRepositories()
    await repositories.githubRepositories.upsert({
      id: '9',
      owner: 'owner',
      name: 'repo',
      defaultBranch: 'main',
      now: 1,
    })
    await repositories.repositoryIndexes.insertQueued({
      id: '9-abc',
      repositoryId: '9',
      commitSha: 'abc',
      embeddingModelId: EMBEDDING_MODEL_ID,
      now: 1,
    })
    await repositories.sourceChunks.insertBatch([chunk('9-abc:0', 0)])
    await repositories.sourceChunks.insertBatch([chunk('9-abc:0', 0)])
    const ids = await repositories.sourceChunks.listIdPage({ indexId: '9-abc', limit: 10 })
    assert.deepEqual(ids, ['9-abc:0'])
  })

  it('when two chunks are stored, then the index records that count', async () => {
    const repositories = openRepositories()
    await repositories.githubRepositories.upsert({
      id: '9',
      owner: 'owner',
      name: 'repo',
      defaultBranch: 'main',
      now: 1,
    })
    await repositories.repositoryIndexes.insertQueued({
      id: '9-abc',
      repositoryId: '9',
      commitSha: 'abc',
      embeddingModelId: EMBEDDING_MODEL_ID,
      now: 1,
    })
    await repositories.sourceChunks.insertBatch([chunk('9-abc:0', 0), chunk('9-abc:1', 1)])

    const stored = await repositories.sourceChunks.countByIndex('9-abc')
    await repositories.repositoryIndexes.recordChunkProgress({ id: '9-abc', chunkCount: stored, chunkTotal: 4, now: 2 })

    const row = await repositories.repositoryIndexes.get('9-abc')
    assert.equal(row?.chunkCount, 2)
    assert.equal(row?.chunkTotal, 4)
  })

  it('when the readme has more than 4 early chunks, then every early chunk is returned', async () => {
    const repositories = openRepositories()
    await repositories.githubRepositories.upsert({
      id: '9',
      owner: 'owner',
      name: 'repo',
      defaultBranch: 'main',
      now: 1,
    })
    await repositories.repositoryIndexes.insertQueued({
      id: '9-abc',
      repositoryId: '9',
      commitSha: 'abc',
      embeddingModelId: EMBEDDING_MODEL_ID,
      now: 1,
    })
    const early = [1, 20, 40, 60, 70].map((startLine, seq) => ({
      ...chunk(`readme-${seq}`, seq),
      path: 'README.md',
      startLine,
      endLine: startLine + 5,
    }))
    const late = { ...chunk('readme-late', 5), path: 'README.md', startLine: 81, endLine: 90 }
    await repositories.sourceChunks.insertBatch([...early, late])
    const rows = await repositories.sourceChunks.listByPath({
      indexId: '9-abc',
      path: 'README.md',
      maxStartLine: 80,
    })
    assert.deepEqual(rows.map((row) => row.id), ['readme-0', 'readme-1', 'readme-2', 'readme-3', 'readme-4'])
  })

  it('when the root readme is missing, then the nested readme chunks are returned', async () => {
    const repositories = openRepositories()
    await repositories.githubRepositories.upsert({
      id: '9',
      owner: 'owner',
      name: 'repo',
      defaultBranch: 'main',
      now: 1,
    })
    await repositories.repositoryIndexes.insertQueued({
      id: '9-abc',
      repositoryId: '9',
      commitSha: 'abc',
      embeddingModelId: EMBEDDING_MODEL_ID,
      now: 1,
    })
    const nested = { ...chunk('nested-readme', 0), path: 'packages/zod/README.md', startLine: 39, endLine: 63 }
    const other = { ...chunk('other-readme', 1), path: 'packages/docs-v3/README_KO.md', startLine: 1, endLine: 10 }
    await repositories.sourceChunks.insertBatch([nested, other])
    const rows = await repositories.sourceChunks.listNestedReadmes({ indexId: '9-abc', maxStartLine: 80 })
    assert.deepEqual(rows.map((row) => row.path), ['packages/zod/README.md'])
  })

  it('when a page of chunks is deleted, then a later chunk remains', async () => {
    const repositories = openRepositories()
    await repositories.githubRepositories.upsert({
      id: '9',
      owner: 'owner',
      name: 'repo',
      defaultBranch: 'main',
      now: 1,
    })
    await repositories.repositoryIndexes.insertQueued({
      id: '9-abc',
      repositoryId: '9',
      commitSha: 'abc',
      embeddingModelId: EMBEDDING_MODEL_ID,
      now: 1,
    })
    await repositories.sourceChunks.insertBatch([chunk('9-abc:0', 0), chunk('9-abc:1', 1)])
    await repositories.sourceChunks.deleteThrough({ indexId: '9-abc', lastId: '9-abc:0' })
    const ids = await repositories.sourceChunks.listIdPage({ indexId: '9-abc', limit: 10 })
    assert.deepEqual(ids, ['9-abc:1'])
  })

  it('when an index was asked about inside the retention window, then the stale list omits it', async () => {
    const repositories = openRepositories()
    const now = 40 * DAY_MS
    await repositories.githubRepositories.upsert({
      id: '9',
      owner: 'owner',
      name: 'repo',
      defaultBranch: 'main',
      now: 1,
    })
    await repositories.repositoryIndexes.insertQueued({
      id: '9-abc',
      repositoryId: '9',
      commitSha: 'abc',
      embeddingModelId: EMBEDDING_MODEL_ID,
      now: 1,
    })
    await repositories.repositoryIndexes.markReady({ id: '9-abc', chunkCount: 1, now: 2 })
    await repositories.repositoryIndexes.recordQuestion({ id: '9-abc', at: now - DAY_MS })
    const stale = await repositories.repositoryIndexes.listStale({ olderThan: now - 30 * DAY_MS })
    assert.deepEqual(stale, [])
  })

  it('when an index has no question for 30 days, then the stale list includes it', async () => {
    const repositories = openRepositories()
    const now = 40 * DAY_MS
    await repositories.githubRepositories.upsert({
      id: '9',
      owner: 'owner',
      name: 'repo',
      defaultBranch: 'main',
      now: 1,
    })
    await repositories.repositoryIndexes.insertQueued({
      id: '9-abc',
      repositoryId: '9',
      commitSha: 'abc',
      embeddingModelId: EMBEDDING_MODEL_ID,
      now: 1,
    })
    await repositories.repositoryIndexes.markReady({ id: '9-abc', chunkCount: 1, now: 2 })
    const stale = await repositories.repositoryIndexes.listStale({ olderThan: now - 30 * DAY_MS })
    assert.deepEqual(stale.map((row) => row.id), ['9-abc'])
  })
})
