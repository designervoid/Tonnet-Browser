import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beginCell, type Cell } from '@ton/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadRelease, readRelease, sha256hex, toncenterSource, type DataSource } from '../reader'

// Chunk contract data exactly as ton-llm packs it: [sealed:1][ref: 4-ary heap-ordered payload tree, 127 B per cell].
function chunkData(bytes: Uint8Array): Uint8Array {
  const n = Math.max(1, Math.ceil(bytes.length / 127))
  const cells: Cell[] = new Array(n)
  for (let i = n - 1; i >= 0; i--) {
    const b = beginCell().storeBuffer(Buffer.from(bytes.subarray(i * 127, (i + 1) * 127)))
    for (let c = 4 * i + 1; c <= 4 * i + 4 && c < n; c++) b.storeRef(cells[c])
    cells[i] = b.endCell()
  }
  return new Uint8Array(beginCell().storeBit(1).storeRef(cells[0]).endCell().toBoc())
}

const addr = (i: number): string => `EQ${String(i).padStart(46, 'A')}`
function chain(fileBytes: Uint8Array, tamper?: (manifest: any) => void) {
  const accounts = new Map<string, Uint8Array>()
  const half = 700
  const parts = [fileBytes.subarray(0, half), fileBytes.subarray(half)]
  const chunks = parts.map((p, i) => {
    accounts.set(addr(i + 1), chunkData(p))
    return { address: addr(i + 1), bytes: p.length, sha256: sha256hex(p) }
  })
  const manifest = {
    name: 'test model',
    files: [{ name: 'm.bin', bytes: fileBytes.length, sha256: sha256hex(fileBytes), chunks }],
  }
  tamper?.(manifest)
  accounts.set(addr(0), chunkData(new TextEncoder().encode(JSON.stringify(manifest))))
  const getData: DataSource = vi.fn(async (a: string) => {
    const d = accounts.get(a)
    if (!d) throw new Error('missing ' + a)
    return d
  })
  return { getData, manifestAddress: addr(0) }
}
const file = Uint8Array.from({ length: 1500 }, (_, i) => (i * 7) % 256)

describe('on-chain model reader', () => {
  let dir = ''
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  it('reassembles the file from chunk contracts and verifies sha256', async () => {
    const { getData, manifestAddress } = chain(file)
    const progress = vi.fn()
    const r = await readRelease(getData, manifestAddress, progress)
    expect(r.files['m.bin']).toEqual(file)
    expect(progress).toHaveBeenLastCalledWith(2, 2, 'm.bin')
  })

  it('rejects a chunk whose sha256 does not match the manifest', async () => {
    const { getData, manifestAddress } = chain(file, (m) => (m.files[0].chunks[1].sha256 = 'f'.repeat(64)))
    await expect(readRelease(getData, manifestAddress)).rejects.toThrow(/sha256 .* != f{64}/)
  })

  it('rejects a whole file whose sha256 does not match', async () => {
    const { getData, manifestAddress } = chain(file, (m) => (m.files[0].sha256 = '0'.repeat(64)))
    await expect(readRelease(getData, manifestAddress)).rejects.toThrow(/m\.bin: sha256/)
  })

  it('caches verified bytes, serves the cache without the chain, and refetches a corrupted cache', async () => {
    dir = await mkdtemp(join(tmpdir(), 'onchain-ai-'))
    const { getData, manifestAddress } = chain(file)
    expect((await loadRelease(dir, manifestAddress, getData)).cached).toBe(false)
    const calls = vi.mocked(getData).mock.calls.length
    const again = await loadRelease(dir, manifestAddress, getData)
    expect(again.cached).toBe(true)
    expect(again.files['m.bin']).toEqual(file)
    expect(vi.mocked(getData).mock.calls.length).toBe(calls)
    await writeFile(join(dir, manifestAddress, 'm.bin'), Buffer.from('corrupt'))
    const healed = await loadRelease(dir, manifestAddress, getData)
    expect(healed.cached).toBe(false)
    expect(new Uint8Array(await readFile(join(dir, manifestAddress, 'm.bin')))).toEqual(file)
  })

  it('retries toncenter rate limits signalled in the body', async () => {
    const data = Buffer.from(chunkData(file)).toString('base64')
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, code: 429, result: 'Ratelimit exceed' })))
      .mockResolvedValueOnce(new Response('', { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, result: { state: 'active', data } })))
    const got = await toncenterSource('https://x', fetchImpl as unknown as typeof fetch, 1)(addr(1))
    expect(Buffer.from(got).toString('base64')).toBe(data)
    expect(fetchImpl).toHaveBeenCalledTimes(3)
  })
})
