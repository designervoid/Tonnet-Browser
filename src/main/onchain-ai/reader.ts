// Reassemble files from TON chunk contracts and verify every SHA-256 (port of ton-llm src/reader.js),
// plus a userData cache so the model is read from chain once.
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { accountDataToBytes } from './boc'

export type DataSource = (address: string) => Promise<Uint8Array>
export type Progress = (done: number, total: number, file: string) => void

const ShaSchema = z.string().regex(/^[0-9a-f]{64}$/)
const AddressSchema = z.string().regex(/^[A-Za-z0-9_-]{48}$/)
export const ManifestSchema = z.object({
  name: z.string().max(200),
  format: z.string().max(200).optional(),
  files: z
    .array(
      z.object({
        name: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/),
        bytes: z
          .number()
          .int()
          .positive()
          .max(64 * 1024 * 1024),
        sha256: ShaSchema,
        chunks: z.array(z.object({ address: AddressSchema, bytes: z.number().int().positive(), sha256: ShaSchema })),
      })
    )
    .min(1)
    .max(8),
})
export type Manifest = z.infer<typeof ManifestSchema>

export const sha256hex = (u8: Uint8Array): string => createHash('sha256').update(u8).digest('hex')
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** toncenter v2 getAddressInformation. Without a key it allows ~1 req/s and signals the limit by HTTP 429 or code 429 in the body. */
export function toncenterSource(endpoint: string, fetchImpl: typeof fetch = fetch, retryMs = 1500): DataSource {
  return async (address) => {
    for (let attempt = 0; ; attempt++) {
      const r = await fetchImpl(`${endpoint}/getAddressInformation?address=${encodeURIComponent(address)}`, {
        signal: AbortSignal.timeout(20_000),
      })
      const j = (await r.json().catch(() => ({ ok: false, code: r.status }))) as {
        ok?: boolean
        code?: number
        error?: string
        result?: { state?: string; data?: string } | string
      }
      if ((r.status === 429 || j.code === 429) && attempt < 20) {
        await sleep(retryMs)
        continue
      }
      if (!j.ok || typeof j.result !== 'object')
        throw new Error(`${address}: ${j.error || String(j.result ?? '') || 'HTTP ' + r.status}`)
      if (j.result.state !== 'active' || !j.result.data) throw new Error(`${address}: account is ${j.result.state}`)
      return new Uint8Array(Buffer.from(j.result.data, 'base64'))
    }
  }
}

export async function readChunk(getData: DataSource, address: string, wantSha?: string): Promise<Uint8Array> {
  const bytes = accountDataToBytes(await getData(address))
  const got = sha256hex(bytes)
  if (wantSha && got !== wantSha) throw new Error(`${address}: sha256 ${got} != ${wantSha}`)
  return bytes
}

export interface Release {
  manifest: Manifest
  files: Record<string, Uint8Array>
}

export async function readRelease(
  getData: DataSource,
  manifestAddress: string,
  onProgress: Progress = () => {}
): Promise<Release> {
  const manifest = ManifestSchema.parse(JSON.parse(new TextDecoder().decode(await readChunk(getData, manifestAddress))))
  const total = manifest.files.reduce((s, f) => s + f.chunks.length, 0)
  let done = 0
  const files: Record<string, Uint8Array> = {}
  for (const f of manifest.files) {
    const buf = new Uint8Array(f.bytes)
    let o = 0
    for (const c of f.chunks) {
      const part = await readChunk(getData, c.address, c.sha256)
      if (o + part.length > f.bytes) throw new Error(`${f.name}: more bytes than the manifest says`)
      buf.set(part, o)
      o += part.length
      onProgress(++done, total, f.name)
    }
    const got = sha256hex(buf)
    if (o !== f.bytes || got !== f.sha256) throw new Error(`${f.name}: sha256 ${got} != ${f.sha256}`)
    files[f.name] = buf
  }
  return { manifest, files }
}

/** Cached release: files are re-hashed against the cached manifest on every load; any mismatch falls back to the chain. */
export async function loadRelease(
  cacheRoot: string,
  manifestAddress: string,
  getData: DataSource,
  onProgress: Progress = () => {}
): Promise<Release & { cached: boolean }> {
  const dir = join(cacheRoot, AddressSchema.parse(manifestAddress))
  try {
    const manifest = ManifestSchema.parse(JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')))
    const files: Record<string, Uint8Array> = {}
    for (const f of manifest.files) {
      const buf = new Uint8Array(await readFile(join(dir, f.name)))
      if (buf.length !== f.bytes || sha256hex(buf) !== f.sha256) throw new Error('cache mismatch')
      files[f.name] = buf
    }
    return { manifest, files, cached: true }
  } catch {
    // no cache or a bad one: read from chain
  }
  const release = await readRelease(getData, manifestAddress, onProgress)
  await mkdir(dir, { recursive: true })
  for (const [name, buf] of Object.entries(release.files)) {
    await writeFile(join(dir, name + '.tmp'), buf)
    await rename(join(dir, name + '.tmp'), join(dir, name))
  }
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(release.manifest))
  return { ...release, cached: false }
}
