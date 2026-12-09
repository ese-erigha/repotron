import { z } from 'zod'
import { FEATURE_NAME_MAX_CHARS, PRESET, QUESTION_MAX_CHARS } from 'repotron-domain'

const turnstileToken = z.string().min(1).optional()

export const questionBodySchema = z.union([
  z.object({ question: z.string().trim().min(1).max(QUESTION_MAX_CHARS), turnstileToken }),
  z.object({ preset: z.literal(PRESET.startHere), turnstileToken }),
  z.object({
    preset: z.literal(PRESET.explainFeature),
    featureName: z.string().trim().min(1).max(FEATURE_NAME_MAX_CHARS),
    turnstileToken,
  }),
])

export type QuestionBody = z.infer<typeof questionBodySchema>
