import type { SourceChunkRecord } from 'db'
import {
  CONTEXT_CHUNKS,
  ERROR_CODE,
  explainFeatureQuestion,
  INDEX_STATUS,
  PRESET,
  PRESET_QUESTION,
  questionNeedsReadme,
  README_FILE,
  README_MAX_START_LINE,
  RETRIEVAL_MODE,
  RETRIEVAL_TOP_K,
  START_HERE_MAX_PATHS,
} from 'repotron-domain'

import type { QuestionBody } from '../questions.schema.ts'

import { getConfig, getRepositories } from '../../../context.ts'
import { RequestError } from '../../../http-error.ts'
import { isMcpCall } from '../../../mcp/mcp-call.ts'
import { consumeLimit, RATE_LIMIT_KIND } from '../../indexes/consume-limit.ts'
import { verifyTurnstile } from '../../indexes/verify-turnstile.ts'
import { keywordSearch, retrieveAnswerChunks, retrieveHybridChunks, semanticSearch, type SearchInput } from '../retrieve-chunks.ts'
import { openAnswerStream } from '../stream-answer.ts'

export type AskQuestionInput = {
  indexId: string
  body: QuestionBody
  remoteIp: string
  evalToken: string
  retrieval: string
}

export async function askQuestion(input: AskQuestionInput): Promise<ReadableStream<Uint8Array>> {
  const startedAt = Date.now()
  if (!isEvalToken(input.evalToken)) {
    if (!isMcpCall()) await requireTurnstile(input.body, input.remoteIp)
    await consumeLimit(RATE_LIMIT_KIND.question, input.remoteIp)
  }
  const row = await getRepositories().repositoryIndexes.get(input.indexId)
  if (!row) throw new RequestError(404, ERROR_CODE.notFound, 'The index does not exist.')
  if (row.status !== INDEX_STATUS.ready) {
    throw new RequestError(409, ERROR_CODE.indexNotReady, 'The index is not ready.')
  }
  const repository = await getRepositories().githubRepositories.get(row.repositoryId)
  if (!repository) throw new RequestError(404, ERROR_CODE.notFound, 'The index does not exist.')
  const question = questionText(input.body)
  const preset = 'preset' in input.body ? input.body.preset : null
  const [found, paths, readme] = await Promise.all([
    retrieveQuestionChunks(input, row.id, question),
    preset === PRESET.startHere
      ? getRepositories().sourceChunks.listPaths({ indexId: row.id, limit: START_HERE_MAX_PATHS })
      : Promise.resolve([]),
    questionNeedsReadme(question, preset) ? listReadme(row.id, repository.name) : Promise.resolve([]),
  ])
  const chunks = prependReadme(found, readme)
  return openAnswerStream({
    index: {
      id: row.id,
      repositoryFullName: `${repository.owner}/${repository.name}`,
      commitSha: row.commitSha,
      owner: repository.owner,
      name: repository.name,
    },
    question,
    preset,
    chunks,
    paths,
    startedAt,
  })
}

function isEvalToken(token: string): boolean {
  return token.length > 0 && token === getConfig().EVAL_TOKEN
}

async function requireTurnstile(body: QuestionBody, remoteIp: string): Promise<void> {
  if (body.turnstileToken === undefined) {
    throw new RequestError(400, ERROR_CODE.validationFailed, 'The Turnstile token is missing.')
  }
  await verifyTurnstile(body.turnstileToken, remoteIp)
}

async function retrieveQuestionChunks(
  input: AskQuestionInput,
  indexId: string,
  question: string,
): Promise<SourceChunkRecord[]> {
  if (!isEvalToken(input.evalToken)) return retrieveAnswerChunks(indexId, question)
  if (input.retrieval === RETRIEVAL_MODE.dense) {
    const search: SearchInput = { indexId, question, limit: CONTEXT_CHUNKS }
    return semanticSearch(search)
  }
  if (input.retrieval === RETRIEVAL_MODE.bm25) {
    const search: SearchInput = { indexId, question, limit: RETRIEVAL_TOP_K }
    return keywordSearch(search)
  }
  if (input.retrieval === RETRIEVAL_MODE.hybrid) return retrieveHybridChunks(indexId, question)
  return retrieveAnswerChunks(indexId, question)
}

async function listReadme(indexId: string, repositoryName: string): Promise<SourceChunkRecord[]> {
  const root = await getRepositories().sourceChunks.listByPath({
    indexId,
    path: README_FILE,
    maxStartLine: README_MAX_START_LINE,
  })
  if (root.length > 0) return root
  const nested = await getRepositories().sourceChunks.listNestedReadmes({
    indexId,
    maxStartLine: README_MAX_START_LINE,
  })
  return asRootReadme(nested, repositoryName)
}

function asRootReadme(chunks: SourceChunkRecord[], repositoryName: string): SourceChunkRecord[] {
  const path = preferredReadmePath(chunks, repositoryName)
  if (path === undefined) return []
  return chunks.filter((chunk) => chunk.path === path).map((chunk) => ({ ...chunk, path: README_FILE }))
}

function preferredReadmePath(chunks: SourceChunkRecord[], repositoryName: string): string | undefined {
  const paths = [...new Set(chunks.map((chunk) => chunk.path))]
  const named = `packages/${repositoryName}/README.md`
  if (paths.includes(named)) return named
  paths.sort((left, right) => chunkCount(chunks, right) - chunkCount(chunks, left) || left.localeCompare(right))
  return paths[0]
}

function chunkCount(chunks: SourceChunkRecord[], path: string): number {
  return chunks.filter((chunk) => chunk.path === path).length
}

function prependReadme(found: SourceChunkRecord[], readme: SourceChunkRecord[]): SourceChunkRecord[] {
  const seen = new Set(found.map((chunk) => chunk.id))
  const extra = readme.filter((chunk) => !seen.has(chunk.id))
  return [...extra, ...found]
}

function questionText(body: QuestionBody): string {
  if ('question' in body) return body.question
  if (body.preset === PRESET.explainFeature) return explainFeatureQuestion(body.featureName)
  return PRESET_QUESTION[body.preset]
}
