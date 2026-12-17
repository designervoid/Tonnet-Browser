import { app } from 'electron'
import { join } from 'node:path'
import { ONCHAIN_AI_TONCENTER_V2 } from '../../../shared/constants'
import { onchainAiLoadContract, onchainAiProgressContract } from '../../../shared/ipc-contract/onchain-ai'
import { emitContractToRenderer } from '../../events/renderer-events'
import { loadRelease, toncenterSource } from '../../onchain-ai/reader'
import { ipcFailure, secureContractHandle } from '../contract-handler'

/** Reads the on-chain model (toncenter v2 over HTTPS), verifies every sha256, caches it in userData. */
export function registerOnchainAiHandlers(): void {
  secureContractHandle(onchainAiLoadContract, async (manifestAddress) => {
    try {
      const release = await loadRelease(
        join(app.getPath('userData'), 'onchain-ai'),
        manifestAddress,
        toncenterSource(ONCHAIN_AI_TONCENTER_V2),
        (done, total, file) => emitContractToRenderer(onchainAiProgressContract, { done, total, file })
      )
      return {
        name: release.manifest.name,
        cached: release.cached,
        files: release.manifest.files.map((f) => ({
          name: f.name,
          bytes: f.bytes,
          sha256: f.sha256,
          chunks: f.chunks.length,
          data: release.files[f.name],
        })),
      }
    } catch (error) {
      return ipcFailure('ONCHAIN_AI_LOAD_FAILED', error instanceof Error ? error.message : String(error), true, error)
    }
  })
}
