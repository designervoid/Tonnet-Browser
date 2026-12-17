import { z } from 'zod'
import { defineEvent, defineRequest } from './definition'
import { ONCHAIN_AI_CHANNELS } from './channels'

/** TON user-friendly address of a manifest chunk contract. */
export const OnchainAiAddressSchema = z.string().regex(/^[A-Za-z0-9_-]{48}$/)

export const onchainAiLoadContract = defineRequest({
  channel: ONCHAIN_AI_CHANNELS.load,
  direction: 'request',
  caller: 'main-renderer',
  authorization: 'main-window',
  rateLimit: { kind: 'fixed-window', maxRequests: 10, windowMs: 60_000, key: 'sender' },
  input: z.tuple([OnchainAiAddressSchema]),
  output: z.object({
    name: z.string(),
    cached: z.boolean(),
    files: z.array(
      z.object({
        name: z.string(),
        bytes: z.number(),
        sha256: z.string(),
        chunks: z.number(),
        data: z.instanceof(Uint8Array),
      })
    ),
  }),
  errors: ['ONCHAIN_AI_LOAD_FAILED'],
  redaction: 'public',
})

const ProgressSchema = z.object({ done: z.number(), total: z.number(), file: z.string() })
export type OnchainAiProgress = z.infer<typeof ProgressSchema>
export const onchainAiProgressContract = defineEvent({
  channel: ONCHAIN_AI_CHANNELS.progress,
  direction: 'event',
  recipient: 'main-renderer',
  payload: z.tuple([ProgressSchema]),
  redaction: 'public',
})

export const ONCHAIN_AI_REQUEST_CONTRACTS = [onchainAiLoadContract] as const
export const ONCHAIN_AI_EVENT_CONTRACTS = [onchainAiProgressContract] as const
export type OnchainAiRelease = z.infer<typeof onchainAiLoadContract.output>
