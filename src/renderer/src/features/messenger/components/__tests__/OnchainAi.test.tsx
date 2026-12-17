// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '@/i18n'
import ChatPage from '../ChatPage'
import DmView from '../chat/DmView'
import { usePreferencesStore } from '@/features/settings/preferences-store'

// Mocked engine: the real one needs the Electron main process (chain read) and a Web Worker.
const engine = vi.hoisted(() => ({
  loadOnchainModel: vi.fn().mockResolvedValue(undefined),
  generateText: vi.fn(async (_m: string, _p: string, onToken: (t: string) => void) => {
    for (const t of [' there', ' was a dog.']) onToken(t)
    return ' there was a dog.'
  }),
}))
vi.mock('@/features/messenger/onchain-ai/engine', async () => {
  const { create } = await import('zustand')
  const useOnchainAi = create(() => ({
    phase: 'ready',
    progress: null,
    error: null,
    info: {
      name: 'stories260K on TON',
      manifest: 'EQC12sq_RLRSRcp7Xr-IpRTf4UfGiXHbtEghC0_jRGkukqus',
      cached: false,
      files: [
        { name: 'stories260K.bin', bytes: 1056540, sha256: 'b0a507e7ad0f' + '0'.repeat(52), chunks: 17 },
        { name: 'tok512.bin', bytes: 6227, sha256: '1'.repeat(64), chunks: 1 },
      ],
    },
  }))
  return { ...engine, useOnchainAi }
})
vi.mock('electron-log/renderer', () => ({
  default: { scope: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }) },
}))

const ok = (v: unknown) => vi.fn().mockResolvedValue(v)
const mockElectron = {
  chat: {
    connect: ok({}),
    disconnect: ok({ disconnected: true }),
    identity: ok({ identityKey: 'a'.repeat(43), name: '' }),
    resolveIdentity: ok({ key: null }),
    dmSend: vi.fn(),
    send: vi.fn(),
  },
  on: vi.fn(() => () => {}),
}

async function type(input: HTMLInputElement, value: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('on-chain AI in Messenger', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    localStorage.clear()
    Object.defineProperty(window, 'electron', { configurable: true, value: mockElectron })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })

  it('Bot tab shows the on-chain model and answers locally', async () => {
    await act(async () => root.render(<ChatPage />))
    const botTab = [...container.querySelectorAll('nav button')].find((b) => b.textContent === 'Bot') as HTMLElement
    await act(async () => botTab.click())

    expect(container.textContent).toContain('TON AI (on-chain)')
    expect(container.textContent).toContain('MIT · karpathy/llama2.c')
    expect(container.textContent).toContain('sha256 b0a507e7')
    const link = container.querySelector('a[href^="https://tonviewer.com/"]') as HTMLAnchorElement
    expect(link.href).toBe('https://tonviewer.com/EQC12sq_RLRSRcp7Xr-IpRTf4UfGiXHbtEghC0_jRGkukqus')
    expect(engine.loadOnchainModel).toHaveBeenCalledWith('EQC12sq_RLRSRcp7Xr-IpRTf4UfGiXHbtEghC0_jRGkukqus')

    await type(container.querySelector('input[aria-label="message to TON AI"]') as HTMLInputElement, 'Once upon a time')
    await act(async () => (container.querySelector('button[aria-label="Send to TON AI"]') as HTMLElement).click())

    expect(engine.generateText).toHaveBeenCalledWith(
      'EQC12sq_RLRSRcp7Xr-IpRTf4UfGiXHbtEghC0_jRGkukqus',
      'Once upon a time',
      expect.any(Function)
    )
    expect(container.textContent).toContain('Once upon a time')
    expect(container.textContent).toContain('there was a dog.')
    expect(mockElectron.chat.send).not.toHaveBeenCalled()
    expect(mockElectron.chat.dmSend).not.toHaveBeenCalled()
  })

  it('composer AI button is hidden by default and, when enabled, drafts into the input without sending', async () => {
    const onInput = vi.fn()
    const onSend = vi.fn()
    const conversation = { peerKey: 'p'.repeat(43), name: 'alice.ton', domain: 'alice.ton', messages: [] }
    const view = (input: string) => (
      <DmView
        conversation={conversation}
        connected
        onRetry={() => {}}
        input={input}
        onInput={onInput}
        onSend={onSend}
        onProfile={() => {}}
        site={false}
        onOpenSite={() => {}}
        onBack={() => {}}
      />
    )
    await act(async () => root.render(view('Hi')))
    expect(container.querySelector('button[aria-label^="AI draft"]')).toBeNull()

    const saved = usePreferencesStore.getState().saved
    await act(async () => usePreferencesStore.setState({ saved: { ...saved, messengerAiComposer: true } }))
    const ai = container.querySelector('button[aria-label^="AI draft"]') as HTMLElement
    expect(ai.textContent).toContain('AI')
    await act(async () => ai.click())

    expect(onInput).toHaveBeenLastCalledWith('Hi there was a dog.')
    expect(onSend).not.toHaveBeenCalled()
    expect(mockElectron.chat.dmSend).not.toHaveBeenCalled()
    usePreferencesStore.setState({ saved })
  })
})
