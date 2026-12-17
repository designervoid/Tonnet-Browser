import { memo, useEffect, useRef, useState } from 'react'
import { Bot } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePreferences } from '@/features/settings/preferences-store'
import { generateText, loadOnchainModel, useOnchainAi } from '@/features/messenger/onchain-ai/engine'
import { SendIcon } from './SendIcon'
import { trimToBoundary } from '@/features/messenger/onchain-ai/text'

interface BotMessage {
  id: number
  self: boolean
  text: string
}
const short = (s: string, a = 6, b = 5): string => (s.length > a + b + 1 ? `${s.slice(0, a)}…${s.slice(-b)}` : s)

/** The Messenger "Bot" tab: a local chat with the model stored in TON contracts. */
function BotView(): React.JSX.Element {
  const { messengerAiManifest: manifest } = usePreferences()
  const { phase, progress, info, error } = useOnchainAi()
  const [messages, setMessages] = useState<BotMessage[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const nextId = useRef(1)

  useEffect(() => {
    loadOnchainModel(manifest).catch(() => {})
  }, [manifest])

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
  }, [messages])

  const send = async (): Promise<void> => {
    const text = input.trim()
    if (!text || busy || phase !== 'ready') return
    setInput('')
    setBusy(true)
    const replyId = nextId.current + 1
    nextId.current += 2
    setMessages((m) => [...m, { id: replyId - 1, self: true, text }, { id: replyId, self: false, text: '' }])
    const append = (t: string): void =>
      setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: x.text + t } : x)))
    try {
      const full = await generateText(manifest, text, append)
      setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: trimToBoundary(full) } : x)))
    } catch (e) {
      append(`\n[error: ${e instanceof Error ? e.message : String(e)}]`)
    } finally {
      setBusy(false)
    }
  }

  const model = info?.files.find((f) => !f.name.startsWith('tok'))
  const chunks = info?.files.reduce((s, f) => s + f.chunks, 0)

  return (
    <div className="relative flex min-w-0 flex-1 flex-col">
      <div className="m-3 mb-0 flex items-center gap-2.5 rounded-full border border-border-subtle bg-elevation-1 px-3 py-1.5 shadow-panel">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary text-identity-foreground">
          <Bot className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold leading-tight text-heading">
            TON AI (on-chain){' '}
            <span className="font-normal text-muted-foreground">{info ? `· ${model?.name ?? info.name}` : ''}</span>
          </div>
          <div className="truncate font-mono text-[12px] leading-tight text-muted-foreground">
            <a
              href={`https://tonviewer.com/${manifest}`}
              target="_blank"
              rel="noreferrer"
              title={manifest}
              className="underline decoration-dotted hover:text-foreground"
            >
              {short(manifest)}
            </a>
            {model && ` · sha256 ${model.sha256.slice(0, 8)}`}
            {' · '}
            <a
              href="https://github.com/karpathy/llama2.c"
              target="_blank"
              rel="noreferrer"
              className="hover:text-foreground"
            >
              MIT · karpathy/llama2.c
            </a>
          </div>
        </div>
      </div>

      <div ref={listRef} className="flex-1 space-y-2 overflow-y-auto px-4 py-4" aria-live="polite">
        <div className="mx-auto max-w-[520px] rounded-card border border-border-subtle bg-elevation-1 px-4 py-3 text-[13px] text-muted-foreground">
          {phase === 'ready' && info ? (
            <>
              <div className="font-medium text-foreground">
                Model {info.cached ? 'loaded from the local cache' : 'downloaded from TON'}: {chunks} contracts, every
                SHA-256 verified.
              </div>
              Runs on this device; nothing you type leaves it. It is a 260K-parameter TinyStories model: it continues
              short stories in English, it does not know facts.
            </>
          ) : phase === 'error' ? (
            <>
              <div className="font-medium text-destructive">Could not load the model: {error}</div>
              <button
                type="button"
                onClick={() => loadOnchainModel(manifest).catch(() => {})}
                className="mt-2 rounded-full bg-primary px-3 py-1 text-[12px] font-semibold text-primary-foreground"
              >
                Retry
              </button>
            </>
          ) : (
            <>
              <div className="font-medium text-foreground">Downloading the model from the TON blockchain…</div>
              <div className="mt-1">
                {progress
                  ? `contract ${progress.done}/${progress.total} · ${progress.file} · SHA-256 verified`
                  : 'reading the manifest contract'}
              </div>
              <div
                className="mt-2 h-1.5 overflow-hidden rounded-full bg-elevation-2"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={progress?.total ?? 1}
                aria-valuenow={progress?.done ?? 0}
              >
                <div
                  className="h-full bg-primary"
                  style={{ width: `${progress ? (100 * progress.done) / progress.total : 2}%` }}
                />
              </div>
            </>
          )}
        </div>
        {messages.map((m) => (
          <div key={m.id} className={cn('flex flex-col', m.self ? 'items-end' : 'items-start')}>
            <div
              className={cn(
                'max-w-[75%] rounded-2xl px-3 py-2 text-sm',
                m.self
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border-subtle bg-elevation-2 text-foreground'
              )}
            >
              <div className="whitespace-pre-wrap break-words">{m.text || '…'}</div>
            </div>
            {!m.self && <div className="mt-0.5 text-[10px] text-muted-foreground">on-chain model · local</div>}
          </div>
        ))}
      </div>

      <div className="m-3 mt-0 flex items-center gap-2 rounded-full border border-border-subtle bg-elevation-1 px-3 py-1.5 shadow-panel">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void send()
            }
          }}
          disabled={phase !== 'ready'}
          className="min-w-0 flex-1 bg-transparent px-1.5 py-1 text-sm text-foreground outline-none placeholder:text-muted-foreground/50 disabled:opacity-50"
          placeholder={phase === 'ready' ? 'Start a story… (e.g. "Once upon a time")' : 'Loading the model…'}
          aria-label="message to TON AI"
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={phase !== 'ready' || busy || !input.trim()}
          aria-label="Send to TON AI"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-identity-foreground transition-opacity hover:bg-primary/90 disabled:opacity-40"
        >
          <SendIcon className="h-[18px] w-[18px]" />
        </button>
      </div>
    </div>
  )
}

export default memo(BotView)
