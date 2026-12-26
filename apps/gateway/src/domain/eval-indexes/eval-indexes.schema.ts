import { z } from 'zod'

export const rebuildEvalIndexSchema = z.object({
  url: z.string().trim().url(),
  commitSha: z.string().regex(/^[0-9a-f]{40}$/),
})
