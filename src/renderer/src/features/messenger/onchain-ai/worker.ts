// Inference off the UI thread: the verified model bytes come in once, tokens stream out.
import { generate, loadModel, loadTokenizer, type Model, type Tokenizer } from './llama2'

export type WorkerIn =
  | { type: 'init'; model: Uint8Array; tokenizer: Uint8Array }
  | { type: 'generate'; id: number; prompt: string; steps: number; temperature: number; seed: number }
export type WorkerOut =
  | { type: 'ready'; params: number }
  | { type: 'token'; id: number; text: string }
  | { type: 'done'; id: number }
  | { type: 'error'; id?: number; message: string }

let model: Model | null = null
let tok: Tokenizer | null = null
const post = (m: WorkerOut): void => self.postMessage(m)

self.onmessage = (e: MessageEvent<WorkerIn>) => {
  const m = e.data
  try {
    if (m.type === 'init') {
      model = loadModel(m.model)
      tok = loadTokenizer(m.tokenizer, model.p.vocab)
      const params =
        Object.values(model.w).reduce((s, a) => s + a.length, 0) -
        (model.w.cls === model.w.tok ? model.w.cls.length : 0)
      post({ type: 'ready', params })
      return
    }
    if (!model || !tok) throw new Error('model not loaded')
    for (const text of generate(model, tok, m.prompt, m)) post({ type: 'token', id: m.id, text })
    post({ type: 'done', id: m.id })
  } catch (error) {
    post({
      type: 'error',
      id: m.type === 'generate' ? m.id : undefined,
      message: error instanceof Error ? error.message : String(error),
    })
  }
}
