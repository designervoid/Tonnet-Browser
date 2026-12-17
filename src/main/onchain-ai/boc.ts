// Dependency-free BOC reader for chunk contracts (port of ton-llm src/boc-lite.js).
// Only what the reader needs: parse ordinary cells, walk the payload tree, return the bytes.

interface Cell {
  data: Uint8Array
  bits: number
  refs: Cell[]
}

export function parseBoc(b: Uint8Array): Cell[] {
  const magic = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0
  if (magic !== 0xb5ee9c72) throw new Error('not a BOC (generic magic only)')
  const flags = b[4]
  const hasIdx = flags & 0x80
  const sz = flags & 7
  const off = b[5]
  let p = 6
  const rd = (n: number): number => {
    let v = 0
    for (let i = 0; i < n; i++) v = v * 256 + b[p++]
    return v
  }
  const nCells = rd(sz)
  const nRoots = rd(sz)
  rd(sz)
  rd(off)
  const roots: number[] = []
  for (let i = 0; i < nRoots; i++) roots.push(rd(sz))
  if (hasIdx) p += nCells * off
  const raw: { data: Uint8Array; bits: number; refs: number[] }[] = []
  for (let i = 0; i < nCells; i++) {
    const d1 = b[p++]
    const d2 = b[p++]
    if (d1 & 8) throw new Error('exotic cell in payload')
    const nRefs = d1 & 7
    const len = Math.ceil(d2 / 2)
    if (p + len > b.length) throw new Error('truncated BOC')
    const data = b.slice(p, p + len)
    p += len
    let bits = len * 8
    if (d2 & 1) {
      // completion tag: strip the trailing 1 and zeros
      const last = data[len - 1]
      let t = 0
      while (t < 8 && !((last >> t) & 1)) t++
      bits = len * 8 - t - 1
    }
    const refs: number[] = []
    for (let r = 0; r < nRefs; r++) refs.push(rd(sz))
    raw.push({ data, bits, refs })
  }
  const cells: Cell[] = raw.map(({ data, bits }) => ({ data, bits, refs: [] }))
  raw.forEach((c, i) => {
    cells[i].refs = c.refs.map((r) => {
      if (!cells[r]) throw new Error('bad cell reference')
      return cells[r]
    })
  })
  return roots.map((i) => cells[i])
}

/** Payload tree: heap order, node i has children 4i+1..4i+4, each node holds whole bytes. */
export function treeToBytes(root: Cell): Uint8Array {
  const out: Uint8Array[] = []
  const q = [root]
  for (let i = 0; i < q.length; i++) {
    const c = q[i]
    if (c.bits % 8) throw new Error('payload cell not byte aligned')
    out.push(c.data.subarray(0, c.bits / 8))
    q.push(...c.refs)
  }
  const r = new Uint8Array(out.reduce((s, x) => s + x.length, 0))
  let o = 0
  for (const x of out) {
    r.set(x, o)
    o += x.length
  }
  return r
}

/** Account data cell of a chunk contract: [sealed:1][ref payload]. */
export function accountDataToBytes(dataBoc: Uint8Array): Uint8Array {
  const [root] = parseBoc(dataBoc)
  if (!root?.refs[0]) throw new Error('chunk data has no payload')
  return treeToBytes(root.refs[0])
}
