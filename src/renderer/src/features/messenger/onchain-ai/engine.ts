// On-chain AI engine: the main process reads + verifies + caches the model; a Web Worker runs it. Nothing else leaves the device.
import { create } from 'zustand'
import { messengerClient } from '@/features/messenger/client'
import type { WorkerIn, WorkerOut } from './worker'

export interface OnchainModelInfo {
  name: string
  manifest: string
  cached: boolean
  files: { name: string; bytes: number; sha256: string; chunks: number }[]
}
interface EngineState {
  phase: 'idle' | 'loading' | 'ready' | 'error'
  progress: { done: number; total: number; file: string } | null
  info: OnchainModelInfo | null
  error: string | null
}
export const useOnchainAi = create<EngineState>(() => ({ phase: 'idle', progress: null, info: null, error: null }))

let worker: Worker | null = null
let loading: Promise<void> | null = null
let loadedManifest = ''
let nextId = 1
const handlers = new Map<number, (m: WorkerOut) => void>()

export function loadOnchainModel(manifest: string): Promise<void> {
  if (loading && loadedManifest === manifest) return loading
  worker?.terminate()
  worker = null
  loadedManifest = manifest
  useOnchainAi.setState({ phase: 'loading', progress: null, info: null, error: null })
  const off = messengerClient.onOnchainAiProgress((progress) => useOnchainAi.setState({ progress }))
  loading = (async () => {
    const release = await messengerClient.loadOnchainModel(manifest)
    // llama2.c release: the tokenizer is tok*.bin, the checkpoint is the other file
    const tokenizer = release.files.find((f) => f.name.startsWith('tok'))
    const model = release.files.find((f) => f !== tokenizer)
    if (!model || !tokenizer) throw new Error('manifest has no model + tokenizer pair')
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    await new Promise<void>((resolve, reject) => {
      w.onmessage = (e: MessageEvent<WorkerOut>) => {
        const m = e.data
        if (m.type === 'ready') resolve()
        else if (m.type === 'error' && m.id === undefined) reject(new Error(m.message))
        else if ('id' in m && m.id !== undefined) handlers.get(m.id)?.(m)
      }
      w.onerror = (e) => reject(new Error(e.message || 'worker failed'))
      w.postMessage({ type: 'init', model: model.data, tokenizer: tokenizer.data } satisfies WorkerIn)
    })
    worker = w
    useOnchainAi.setState({
      phase: 'ready',
      info: {
        name: release.name,
        manifest,
        cached: release.cached,
        files: release.files.map(({ data: _d, ...f }) => f),
      },
    })
  })()
    .catch((error: unknown) => {
      loading = null
      useOnchainAi.setState({ phase: 'error', error: error instanceof Error ? error.message : String(error) })
      throw error
    })
    .finally(off)
  return loading
}

/** Streams a continuation of `prompt` from the local model; resolves with the full text. */
export async function generateText(
  manifest: string,
  prompt: string,
  onToken: (text: string) => void,
  { steps = 120, temperature = 0.8 } = {}
): Promise<string> {
  await loadOnchainModel(manifest)
  const w = worker
  if (!w) throw new Error('model not loaded')
  const id = nextId++
  let out = ''
  return new Promise((resolve, reject) => {
    handlers.set(id, (m) => {
      if (m.type === 'token') {
        out += m.text
        onToken(m.text)
      } else {
        handlers.delete(id)
        if (m.type === 'done') resolve(out)
        else if (m.type === 'error') reject(new Error(m.message))
      }
    })
    w.postMessage({ type: 'generate', id, prompt, steps, temperature, seed: (Date.now() % 1e9) + 1 } satisfies WorkerIn)
  })
}
