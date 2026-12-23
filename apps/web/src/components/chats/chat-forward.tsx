'use client'

import { useRef, useState } from 'react'
import { fetchApi } from '@/lib/api'
import { ChatShare } from './chat-share'
import { parseChatImageItems } from './chat-image-viewer'

type ChatRow = { id: string; messageType: string; content: string; createdAt: string }
type Target = { friendId: string; friendName: string; lineAccountId: string | null }
type Preview = { id: string; target: string; name: string; items: (
  { type: 'text'; text: string } | { type: 'image'; previewImageUrl: string }
)[] }

export function ChatForward({ source, account, messages }: {
  source: string; account?: string | null; messages: ChatRow[]
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [targets, setTargets] = useState<Target[]>([])
  const [target, setTarget] = useState('')
  const [ids, setIds] = useState<string[]>([])
  const [plan, setPlan] = useState<Preview | null>(null)
  const [accepted, setAccepted] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [open, setOpen] = useState(false)

  const path = '/api/chats/' + encodeURIComponent(source) + '/forward/'
  const storageKey = 'chat-forward:' + source
  function remember(id?: string) {
    try {
      if (id) sessionStorage.setItem(storageKey, id)
      else sessionStorage.removeItem(storageKey)
    } catch { /* The current dialog also retains the job ID. */ }
  }

  async function start() {
    setOpen(true)
    dialog.current?.showModal()
    if (plan) return
    setBusy(true)
    setError('')
    try {
      let saved: string | null = null
      try { saved = sessionStorage.getItem(storageKey) } catch { /* Storage is optional. */ }
      if (saved) {
        const previous = await fetchApi<(Preview & { accepted: number }) | { error: string }>(path + encodeURIComponent(saved))
        if ('error' in previous) {
          remember()
          setError(previous.error)
        } else {
          setPlan(previous)
          setAttempted(true)
          setAccepted(previous.accepted)
        }
      }
    } catch { setError('前回の転送を確認できませんでした。') }
    finally { setBusy(false) }
  }

  async function loadTargets() {
    setError('')
    try {
      const result = await fetchApi<{ data: Target[] }>('/api/chats' + (account ? '?lineAccountId=' + encodeURIComponent(account) : ''))
      setTargets(result.data.filter(t => t.friendId !== source && t.lineAccountId === (account ?? null)))
    } catch { setTargets([]); setError('転送先を読み込めませんでした。公式LINE内の転送を開き直してください。') }
  }

  function close() {
    dialog.current?.close()
    setOpen(false)
    if (plan && attempted && accepted < plan.items.length) return
    remember()
    setPlan(null)
    setTarget('')
    setIds([])
    setAccepted(0)
    setAttempted(false)
  }

  async function preview() {
    setBusy(true)
    setError('')
    try {
      const result = await fetchApi<Preview | { error: string }>(path + 'preview', {
        method: 'POST', body: JSON.stringify({ target, ids }),
      })
      if ('error' in result) setError(result.error)
      else setPlan(result)
    } catch { setError('内容を確認できませんでした。もう一度お試しください。') }
    finally { setBusy(false) }
  }

  async function send() {
    if (!plan || busy) return
    setBusy(true)
    setError('')
    setAttempted(true)
    remember(plan.id)
    let offset = accepted
    try {
      while (offset < plan.items.length) {
        const result = await fetchApi<{ accepted: number } | { error: string }>(path + plan.id + '/send', {
          method: 'POST', body: JSON.stringify({ target: plan.target, offset }),
        })
        if ('error' in result) { setError(result.error); break }
        if (result.accepted <= offset) throw new Error()
        offset = result.accepted
        setAccepted(offset)
      }
    } catch { setError('受付結果を確認できません。同じ転送を再試行してください。') }
    finally { setBusy(false) }
  }

  const selected = messages.filter(m => ids.includes(m.id))

  return <>
    <button className="self-start px-4 py-2 text-sm text-green-800" onClick={start}>メッセージを選んで共有</button>
    <dialog aria-label="メッセージの共有と転送" ref={dialog} onCancel={e => { e.preventDefault(); if (!busy) close() }}
      className="m-auto w-full max-w-lg max-h-[90dvh] rounded-lg p-4 backdrop:bg-black/50">
      {open && <div className="space-y-3 text-sm">
        <h2 className="font-bold">{plan ? '転送内容の確認' : '共有するメッセージを選択'}</h2>
        {plan ? <>
          <p>転送先　<strong>{plan.name}</strong>（{plan.target.slice(-8)}）</p>
          <ol className="max-h-[48dvh] overflow-auto list-decimal pl-6">
            {plan.items.map((item, i) => <li key={i} className="py-1 whitespace-pre-wrap break-words">
              {item.type === 'text' ? item.text : <img src={item.previewImageUrl} className="max-h-28" alt="転送する画像" />}
            </li>)}
          </ol>
          {attempted && <p role="status">LINE受付済み {accepted} / {plan.items.length} 件</p>}
          {accepted < plan.items.length && <button disabled={busy} className="bg-green-700 text-white rounded px-3 py-2" onClick={send}>
            {busy ? '送信中…' : attempted ? '未受付分を再試行' : 'この内容で転送する'}
          </button>}
          {!attempted && <button className="p-2" onClick={() => setPlan(null)}>選び直す</button>}
          {attempted && !busy && accepted < plan.items.length && <button className="p-2" onClick={() => {
            remember()
            setPlan(null)
            setIds([])
            setAccepted(0)
            setAttempted(false)
            setError('')
          }}>残りの転送を中止</button>}
        </> : <>
          <div className="max-h-[48dvh] overflow-auto divide-y">
            {messages.filter(m => ['text', 'image'].includes(m.messageType)).map(m =>
              <label key={m.id} className="flex gap-2 py-2 items-start">
                <input type="checkbox" checked={ids.includes(m.id)} disabled={busy || (!ids.includes(m.id) && ids.length >= 25)}
                  onChange={e => setIds(e.target.checked ? [...ids, m.id] : ids.filter(id => id !== m.id))} />
                <span className="min-w-0 whitespace-pre-wrap break-words">
                  <small className="block text-gray-500">{new Date(m.createdAt).toLocaleString('ja-JP')}</small>
                  {m.messageType === 'text' ? m.content : parseChatImageItems(m.content).length ?
                    parseChatImageItems(m.content).map((img, i) => <img key={i} src={img.preview} loading="lazy" className="max-h-20" alt="写真" />)
                    : '取得できない画像'}
                </span>
              </label>)}
          </div>
          {selected.length === ids.length ? <ChatShare source={source} rows={selected} /> :
            <p role="alert">選択したメッセージの一部を表示できません。閉じて選び直してください。</p>}
          <details onToggle={e => { if (e.currentTarget.open) void loadTargets() }}>
            <summary className="cursor-pointer py-2">公式LINE内で転送</summary>
            <label className="block">転送先
              <select className="block w-full p-2 border rounded" value={target} disabled={busy} onChange={e => setTarget(e.target.value)}>
                <option value="">トークを選択</option>
                {targets.map(t => <option key={t.friendId} value={t.friendId}>{t.friendName}（{t.friendId.slice(-8)}）</option>)}
              </select>
            </label>
            <button disabled={busy || !target || !ids.length} onClick={preview}
              className="rounded border px-3 py-2 disabled:opacity-50">{ids.length}件の内容を確認</button>
          </details>
        </>}
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <button disabled={busy} className="ml-2 p-2" onClick={close}>閉じる</button>
      </div>}
    </dialog>
  </>
}
