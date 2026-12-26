import { Hono } from 'hono'

import { parseRequest } from '../../http-error.ts'
import { rebuildEvalIndexSchema } from './eval-indexes.schema.ts'
import { deleteEvalIndex } from './usecases/delete-eval-index.usecase.ts'
import { rebuildEvalIndex } from './usecases/rebuild-eval-index.usecase.ts'

const EVAL_TOKEN_HEADER = 'x-repotron-eval-token'

const evalIndexes = new Hono()

evalIndexes.post('/', async (c) => {
  const body = parseRequest(rebuildEvalIndexSchema, await c.req.json())
  const result = await rebuildEvalIndex({
    url: body.url,
    commitSha: body.commitSha,
    evalToken: c.req.header(EVAL_TOKEN_HEADER) ?? '',
  })
  return c.json(result.index, result.status)
})

evalIndexes.post('/:id/deletions', async (c) => {
  const index = await deleteEvalIndex({
    indexId: c.req.param('id'),
    evalToken: c.req.header(EVAL_TOKEN_HEADER) ?? '',
  })
  return c.json(index)
})

export default evalIndexes
