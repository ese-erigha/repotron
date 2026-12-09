import { explainFeatureQuestion, PRESET, PRESET_QUESTION } from 'repotron-domain'

import type { QuestionBody } from '../services/api/answer-stream.service'

type PendingBody =
  | { question: string }
  | { preset: typeof PRESET.startHere }
  | { preset: typeof PRESET.explainFeature; featureName: string }

/** A question before the browser check token is attached. */
export type PendingAsk = {
  body: PendingBody
  label: string
}

/** One question for the answer stream: the request body, and the text that the answer shows above it. */
export type AskRequest = {
  body: QuestionBody
  label: string
}

export function withTurnstile(pending: PendingAsk, turnstileToken: string): AskRequest {
  return { label: pending.label, body: { ...pending.body, turnstileToken } }
}

export function questionRequest(question: string): PendingAsk {
  return { body: { question }, label: question }
}

export function startHereRequest(): PendingAsk {
  return { body: { preset: PRESET.startHere }, label: PRESET_QUESTION[PRESET.startHere] }
}

export function explainFeatureRequest(featureName: string): PendingAsk {
  return { body: { preset: PRESET.explainFeature, featureName }, label: explainFeatureQuestion(featureName) }
}
