import {
  buildIndexId,
  EMBEDDING_MODEL_ID,
  ERROR_CODE,
  INDEX_STATUS,
  parseRepositoryLink,
  type IndexView,
} from 'repotron-domain'

import { log } from 'log'

import { getRepositories, getRepositoryIndexing } from '../../../context.ts'
import { RequestError } from '../../../http-error.ts'
import {
  countRepositoryFiles,
  readCommit,
  readGithubRepository,
  type GithubRepository,
} from '../../indexes/github-repository.ts'
import { toIndexView } from '../../indexes/index-view.ts'
import { requireEvalToken } from '../require-eval-token.ts'
import { startEvalDeletion } from './delete-eval-index.usecase.ts'

export type RebuildEvalIndexInput = { url: string; commitSha: string; evalToken: string }
export type RebuildEvalIndexResult = { status: 200 | 201; index: IndexView }

export async function rebuildEvalIndex(input: RebuildEvalIndexInput): Promise<RebuildEvalIndexResult> {
  requireEvalToken(input.evalToken)
  const link = parseRepositoryLink(input.url)
  if (!link) throw new RequestError(400, ERROR_CODE.validationFailed, 'The repository link is invalid.')
  const repository = await readGithubRepository(link)
  const commitSha = await readCommit(link, input.commitSha)
  const indexId = buildIndexId(repository.id, commitSha)
  const existing = await getRepositories().repositoryIndexes.get(indexId)
  if (existing && isBusy(existing.status)) {
    throw new RequestError(409, ERROR_CODE.indexNotReady, 'The index is not ready.')
  }
  if (existing) {
    await startEvalDeletion(indexId)
    const deleting = await getRepositories().repositoryIndexes.get(indexId)
    if (!deleting) throw new RequestError(500, ERROR_CODE.internal, 'Something went wrong.')
    return { status: 200, index: await toIndexView(deleting, repository) }
  }
  await countRepositoryFiles(link, commitSha)
  const created = await createEvalIndex({ repository, commitSha, indexId })
  return { status: 201, index: created }
}

function isBusy(status: string): boolean {
  return status === INDEX_STATUS.queued || status === INDEX_STATUS.parsing || status === INDEX_STATUS.embedding
}

async function createEvalIndex(input: {
  repository: GithubRepository
  commitSha: string
  indexId: string
}): Promise<IndexView> {
  const now = Date.now()
  await getRepositories().githubRepositories.upsert({
    id: input.repository.id,
    owner: input.repository.owner,
    name: input.repository.name,
    defaultBranch: input.repository.defaultBranch,
    now,
  })
  await getRepositories().repositoryIndexes.insertQueued({
    id: input.indexId,
    repositoryId: input.repository.id,
    commitSha: input.commitSha,
    embeddingModelId: EMBEDDING_MODEL_ID,
    now,
  })
  await startOrRestartWorkflow(input)
  const row = await getRepositories().repositoryIndexes.get(input.indexId)
  if (!row) throw new RequestError(500, ERROR_CODE.internal, 'Something went wrong.')
  return toIndexView(row, input.repository)
}

async function startOrRestartWorkflow(input: {
  repository: GithubRepository
  commitSha: string
  indexId: string
}): Promise<void> {
  const instanceId = `${input.indexId}-${Date.now()}`
  try {
    await getRepositoryIndexing().create({
      id: instanceId,
      params: {
        indexId: input.indexId,
        owner: input.repository.owner,
        name: input.repository.name,
        commitSha: input.commitSha,
      },
    })
  } catch (error) {
    if (isExistingInstance(error)) {
      await getRepositoryIndexing().get(instanceId).restart()
      return
    }
    log.error('index_start_failed', input.indexId, error)
    await getRepositories().repositoryIndexes.markFailed({
      id: input.indexId,
      failedStage: INDEX_STATUS.queued,
      failureReason: 'Indexing failed at the queued stage.',
      now: Date.now(),
    })
    throw new RequestError(503, ERROR_CODE.githubUnavailable, 'The index job did not start.')
  }
}

function isExistingInstance(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : ''
  return message.includes('already exists')
}
