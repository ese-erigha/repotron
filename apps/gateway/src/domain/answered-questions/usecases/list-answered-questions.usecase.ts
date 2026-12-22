import { ERROR_CODE } from 'repotron-domain'

import { getConfig, getRepositories } from '../../../context.ts'
import { RequestError } from '../../../http-error.ts'

const REVIEW_LIMIT = 30

export type AnsweredQuestionReview = {
  id: string
  indexId: string
  repositoryFullName: string
  commitSha: string
  question: string
  answer: string
  createdAt: number
}

export async function listAnsweredQuestions(evalToken: string): Promise<AnsweredQuestionReview[]> {
  if (evalToken.length === 0 || evalToken !== getConfig().EVAL_TOKEN) {
    throw new RequestError(403, ERROR_CODE.unauthorized, 'The eval token is missing or wrong.')
  }
  const rows = await getRepositories().answeredQuestions.listRecent(REVIEW_LIMIT)
  return rows.map((row) => ({
    id: row.id,
    indexId: row.indexId,
    repositoryFullName: row.repositoryFullName,
    commitSha: row.commitSha,
    question: row.question,
    answer: row.answer,
    createdAt: row.createdAt,
  }))
}
