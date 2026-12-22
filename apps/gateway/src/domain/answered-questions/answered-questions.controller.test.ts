import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import app from '../../app.ts'

const env = {
  APP_ORIGIN: 'https://repotron.example',
  CLOUDFLARE_ACCOUNT_ID: 'account',
  AI_GATEWAY_ID: 'gateway',
  ANSWER_MODEL_ID: 'model',
  TURNSTILE_SECRET: 'turnstile',
  GITHUB_TOKEN: 'github',
  OPENROUTER_API_KEY: 'openrouter',
  CF_AIG_TOKEN: 'gateway-token',
  EVAL_TOKEN: 'eval-token',
  DB: {},
}

describe('listAnsweredQuestions', () => {
  it('when the eval token is missing, then the review list is refused', async () => {
    const response = await app.request('/api/v1/answered-questions', {}, env)

    assert.equal(response.status, 403)
  })
})
