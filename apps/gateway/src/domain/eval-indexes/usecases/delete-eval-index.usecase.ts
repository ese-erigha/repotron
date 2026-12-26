import { ERROR_CODE, type IndexView } from 'repotron-domain'

import { log } from 'log'

import { getIndexDeletion, getRepositories } from '../../../context.ts'
import { RequestError } from '../../../http-error.ts'
import { toIndexView } from '../../indexes/index-view.ts'
import { requireEvalToken } from '../require-eval-token.ts'

export type DeleteEvalIndexInput = { indexId: string; evalToken: string }

export async function deleteEvalIndex(input: DeleteEvalIndexInput): Promise<IndexView> {
  requireEvalToken(input.evalToken)
  const row = await getRepositories().repositoryIndexes.get(input.indexId)
  if (!row) throw new RequestError(404, ERROR_CODE.notFound, 'The index does not exist.')
  const repository = await getRepositories().githubRepositories.get(row.repositoryId)
  if (!repository) throw new RequestError(404, ERROR_CODE.notFound, 'The index does not exist.')
  await startEvalDeletion(input.indexId)
  const deleting = await getRepositories().repositoryIndexes.get(input.indexId)
  if (!deleting) throw new RequestError(404, ERROR_CODE.notFound, 'The index does not exist.')
  return toIndexView(deleting, repository)
}

export async function startEvalDeletion(indexId: string): Promise<void> {
  const instance = { id: `eval-del-${indexId}-${Date.now()}`, params: { indexId } }
  try {
    await getIndexDeletion().create(instance)
  } catch (error) {
    log.error('deletion_start_failed', indexId, error)
    throw new RequestError(500, ERROR_CODE.internal, 'The index deletion did not start.')
  }
}
