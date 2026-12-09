import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ERROR_CODE } from 'repotron-domain'

import { RequestError } from '../http-error.ts'
import { MCP_ACCESS, readMcpAccess } from './mcp-auth.ts'

const env = { MCP_TOKEN: 'operator-token', MCP_PUBLIC_TOKEN: 'public-token' }

describe('readMcpAccess', () => {
  it('when the operator bearer matches, then the call is the operator', () => {
    assert.equal(readMcpAccess('Bearer operator-token', env), MCP_ACCESS.operator)
  })

  it('when the public bearer matches, then the call is public', () => {
    assert.equal(readMcpAccess('Bearer public-token', env), MCP_ACCESS.public)
  })

  it('when the bearer token is wrong, then the call is rejected', () => {
    assert.throws(
      () => readMcpAccess('Bearer other-token', env),
      (error: unknown) =>
        error instanceof RequestError &&
        error.status === 401 &&
        error.code === ERROR_CODE.unauthorized &&
        error.message === 'The MCP token is wrong.',
    )
  })

  it('when both secrets are missing, then the call says the token is not set', () => {
    assert.throws(
      () => readMcpAccess(null, {}),
      (error: unknown) => error instanceof RequestError && error.message === 'The MCP token is not set.',
    )
  })
})
