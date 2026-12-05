'use client'

import { useEffect, useRef, useState } from 'react'
import { canShareSelection } from '@/lib/chat-share'
import { fetchChatPhoto } from '@/lib/api'

type Row = { id: string; messageType: string; content: string }
type Part = { text: string } | { message: string; index: number }

function partsFor(row: Row): Part[] {
  if (row.messageType === 'text') return [{ text: row.content }]
  let count = 1
  try {
    const parsed = JSON.parse(row.content)
    if (Array.isArray(parsed)) count = Math.max(1, parsed.length)
  } catch { /* Keep an unavailable photo visible in the selection. */ }
  return Array.from({ length: count }, (_, index) => ({ message: row.id, index }))
}

export function ChatShare({ source, rows }: { source: string; rows: Row[] }) {
  const parts = rows.flatMap(partsFor)
  const photos = parts.filter(part => 'message' in part)
  const photoKey = JSON.stringify(photos)
  const cache = useRef(new Map<string, Blob>())
  const [loaded, setLoaded] = useState<{ key: string; blobs: (Blob | null)[] }>()
  const [retry, setRetry] = useState(0)
  const [notice, setNotice] = useState('')
  const [manualCopy, setManualCopy] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    const requested: typeof photos = JSON.parse(photoKey)
    const keys = requested.map(p => JSON.stringify([source, p.message, p.index]))
    for (const key of cache.current.keys()) {
      if (!keys.includes(key)) cache.current.delete(key)
    }
    Promise.all(requested.map(async (p, i) => {
      const cached = cache.current.get(keys[i])
      if (cached) return cached
      const blob = await fetchChatPhoto(source, p.message, p.index, controller.signal).catch(() => null)
      if (blob && !controller.signal.aborted) cache.current.set(keys[i], blob)
      return blob
    }))
      .then(blobs => { if (!controller.signal.aborted) setLoaded({ key: photoKey, blobs }) })
    return () => controller.abort()
  }, [source, photoKey, retry])

  const blobs = loaded?.key === photoKey ? loaded.blobs : []
  let photoIndex = 0
  const files: File[] = []
  const transcript = parts.map((part, i) => {
    if ('text' in part) return part.text
    const blob = blobs[photoIndex++]
    const label = '写真' + String(i + 1).padStart(2, '0')
    if (blob) {
      const ext = blob.type === 'image/jpeg' ? 'jpg' : blob.type.slice(6)
      files.push(new File([blob], label + '.' + ext, { type: blob.type }))
    }
    return '［' + label + '］'
  }).join('\n\n')
  const hasText = parts.some(part => 'text' in part)
  const pending = photos.length > blobs.length
  const failed = blobs.some(blob => !blob)
  const data: ShareData = {}
  if (hasText) data.text = transcript
  if (photos.length) data.files = files
  const available = !pending && !failed && canShareSelection(data)

  async function share() {
    try {
      await navigator.share(data)
      setNotice('共有先への引き渡しが終了しました。')
    } catch (err) {
      setNotice(err instanceof Error && err.name === 'AbortError'
        ? '共有を取り消したか、共有先が見つかりません。'
        : '共有できませんでした。文章のコピーや写真の保存を利用してください。')
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(transcript)
      setNotice('文章をコピーしました。')
    } catch { setManualCopy(true) }
  }

  function save(file: File) {
    const href = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = href
    link.download = file.name
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(href), 60000)
  }

  return <div className="space-y-2">
    <button disabled={!available} onClick={share} className="rounded bg-green-700 text-white px-3 py-2 disabled:opacity-50">
      外部アプリに共有
    </button>
    {pending && <p role="status">写真を準備中…</p>}
    {failed && <p role="alert">写真{blobs.filter(blob => !blob).length}枚を読み込めませんでした。
      <button className="underline" onClick={() => { setLoaded(undefined); setRetry(n => n + 1) }}>再読込</button></p>}
    {!!rows.length && !pending && !failed && !available && <p>この選択内容は共有メニューで扱えません。</p>}
    {!!photos.length && hasText && <p>写真の位置は本文の番号と添付名で確認できます。共有先によっては本文や写真の一部だけが表示されます。送信前にご確認ください。</p>}
    {!hasText && photos.length > 1 && <p>共有先で写真の枚数と添付名の順番をご確認ください。</p>}
    <div className="flex flex-wrap gap-2">
      {hasText && <button className="underline" onClick={copy}>文章をコピー</button>}
      {files.map(file => <button key={file.name} className="underline" onClick={() => save(file)}>{file.name} を保存</button>)}
    </div>
    {manualCopy && <label>文章を選択してコピー<textarea className="block w-full" readOnly value={transcript} onFocus={e => e.target.select()} /></label>}
    {notice && <p role="status">{notice}</p>}
  </div>
}
