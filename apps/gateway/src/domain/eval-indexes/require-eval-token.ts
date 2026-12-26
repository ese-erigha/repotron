import { ERROR_CODE } from 'repotron-domain'

import { getConfig } from '../../context.ts'
import { RequestError } from '../../http-error.ts'

export function requireEvalToken(evalToken: string): void {
  if (evalToken.length === 0 || evalToken !== getConfig().EVAL_TOKEN) {
    throw new RequestError(403, ERROR_CODE.unauthorized, 'The eval token is missing or wrong.')
  }
}
