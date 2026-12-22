import { Hono } from 'hono'

import { listAnsweredQuestions } from './usecases/list-answered-questions.usecase.ts'

const EVAL_TOKEN_HEADER = 'x-repotron-eval-token'

const answeredQuestions = new Hono()

answeredQuestions.get('/', async (c) => {
  const questions = await listAnsweredQuestions(c.req.header(EVAL_TOKEN_HEADER) ?? '')
  return c.json({ questions })
})

export default answeredQuestions
