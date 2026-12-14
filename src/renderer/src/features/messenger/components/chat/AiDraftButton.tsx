import { memo, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { usePreferences } from '@/features/settings/preferences-store'
import { generateText } from '@/features/messenger/onchain-ai/engine'
import { trimToBoundary } from '@/features/messenger/onchain-ai/text'

/** Composer "AI" button: continues the draft with the on-chain model on this device. It never sends. */
function AiDraftButton({
  input,
  onInput,
  disabled,
}: {
  input: string
  onInput: (v: string) => void
  disabled?: boolean
}) {
  const { messengerAiComposer, messengerAiManifest } = usePreferences()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!messengerAiComposer) return null
  const draft = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const base = input.trimEnd()
    let acc = ''
    try {
      const full = await generateText(messengerAiManifest, base, (t) => onInput(base + (acc += t)), { steps: 40 })
      onInput(base + trimToBoundary(full))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <button
      type="button"
      onClick={() => void draft()}
      disabled={disabled || busy}
      aria-label="AI draft (on-chain model, not sent)"
      title={
        error ?? 'AI: continue this draft with the on-chain model on this device. You review and send it yourself.'
      }
      className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-primary/40 px-2.5 text-[12px] font-semibold text-primary transition-colors hover:bg-primary/10 disabled:opacity-40"
    >
      <Sparkles className={busy ? 'h-3.5 w-3.5 animate-pulse' : 'h-3.5 w-3.5'} />
      {error ? 'AI !' : 'AI'}
    </button>
  )
}

export default memo(AiDraftButton)
