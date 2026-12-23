'use client'

import { useEffect, useState } from 'react'
import { authHeadersForFetch, clearClientSession, usesBearerAuth } from '@/lib/session-auth'
import { getCsrfToken } from '@/lib/api'

interface PasskeyItem {
  id: string
  name: string
  createdAt: number
  lastUsedAt: number | null
}

async function authFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL
  if (!apiUrl) throw new Error('NEXT_PUBLIC_API_URL is not set')

  const headers: Record<string, string> = {
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    ...authHeadersForFetch(),
  }
  const method = (init.method ?? 'GET').toUpperCase()
  if (!usesBearerAuth() && method !== 'GET' && method !== 'HEAD') {
    const csrf = getCsrfToken()
    if (csrf) headers['X-CSRF-Token'] = csrf
  }

  const res = await fetch(`${apiUrl}${path}`, {
    ...init,
    credentials: usesBearerAuth() ? 'omit' : 'include',
    headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`)
  }
  return data as T
}

export default function PasskeysPage() {
  const [keys, setKeys] = useState<PasskeyItem[]>([])
  const [name, setName] = useState('この端末')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)
  const [supported, setSupported] = useState(true)

  const loadKeys = async () => {
    setLoading(true)
    try {
      const res = await authFetch<{ success: boolean; data: PasskeyItem[] }>('/api/auth/passkeys')
      setKeys(res.data ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'パスキー一覧を取得できませんでした')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setSupported(typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined')
    void loadKeys()
  }, [])

  const handleRegister = async () => {
    if (!name.trim()) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { startRegistration } = await import('@simplewebauthn/browser')
      const optRes = await authFetch<{
        data: {
          options: Parameters<typeof startRegistration>[0]['optionsJSON']
          challengeId: string
        }
      }>('/api/auth/passkeys/register/options', { method: 'POST', body: '{}' })

      const response = await startRegistration({ optionsJSON: optRes.data.options })
      await authFetch('/api/auth/passkeys/register/verify', {
        method: 'POST',
        body: JSON.stringify({
          challengeId: optRes.data.challengeId,
          response,
          name: name.trim(),
        }),
      })
      setNotice('パスキーを登録しました。次回から顔認証・指紋認証でログインできます。')
      setName('この端末')
      await loadKeys()
    } catch (e) {
      const msg = e instanceof Error ? e.message : '登録に失敗しました'
      if (msg.includes('reauth_required')) {
        setError('セキュリティ保護のため、一度ログアウトしてログインし直してから10分以内に登録してください。')
      } else if (e instanceof Error && e.name === 'NotAllowedError') {
        setError('パスキー登録がキャンセルされました。')
      } else {
        setError(msg)
      }
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async (id: string) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await authFetch(`/api/auth/passkeys/${encodeURIComponent(id)}`, { method: 'DELETE' })
      setPendingDeleteId(null)
      setNotice('パスキーを削除しました。')
      await loadKeys()
    } catch (e) {
      setError(e instanceof Error ? e.message : '削除に失敗しました')
    } finally {
      setBusy(false)
    }
  }

  const handleLogoutAll = async () => {
    setBusy(true)
    setError('')
    try {
      await authFetch('/api/auth/logout-all', { method: 'POST', body: '{}' })
      clearClientSession()
      window.location.href = '/login'
    } catch (e) {
      setError(e instanceof Error ? e.message : '全端末ログアウトに失敗しました')
      setBusy(false)
    }
  }

  return (
    <div className="p-6 max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">ログイン・パスキー設定</h1>
        <p className="text-sm text-gray-500 mt-1">
          パスキーを登録しておくと、次回から Face ID・Touch ID・端末のロック解除だけで安全にログインできます。
        </p>
      </div>

      {notice && (
        <div className="px-4 py-3 rounded-lg bg-green-50 border border-green-200 text-sm text-green-800">
          {notice}
        </div>
      )}

      {error && (
        <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* パスキー登録 */}
      <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-gray-900">新しいパスキーを登録</h2>
          <p className="text-xs text-gray-500 mt-1">
            登録はログイン直後（10分以内）に実行できます。管理画面のURLを変更した場合は再登録が必要です。
          </p>
        </div>

        {!supported ? (
          <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            このブラウザはパスキー（WebAuthn）に対応していません。
          </p>
        ) : (
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              aria-label="パスキー名"
              value={name}
              maxLength={100}
              onChange={(e) => setName(e.target.value)}
              placeholder="例: 自分のiPhone / 仕事用Mac"
              className="flex-1 px-3.5 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
            />
            <button
              type="button"
              disabled={busy || !name.trim()}
              onClick={() => void handleRegister()}
              className="px-4 py-2.5 rounded-lg text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
              style={{ backgroundColor: '#06C755' }}
            >
              {busy ? '処理中...' : 'この端末のパスキーを登録'}
            </button>
          </div>
        )}
      </section>

      {/* 登録済みパスキー一覧 */}
      <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
        <h2 className="text-base font-semibold text-gray-900">登録済みのパスキー</h2>

        {loading ? (
          <p className="text-sm text-gray-400">読み込み中...</p>
        ) : keys.length === 0 ? (
          <p className="text-sm text-gray-500">まだパスキーは登録されていません。</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {keys.map((key) => (
              <li key={key.id} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-gray-900">{key.name}</p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    登録日: {new Date(key.createdAt * 1000).toLocaleDateString('ja-JP')}
                    {key.lastUsedAt
                      ? ` ・ 最終利用: ${new Date(key.lastUsedAt * 1000).toLocaleDateString('ja-JP')}`
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPendingDeleteId(key.id)}
                  className="px-3 py-1.5 text-xs font-medium text-red-600 border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-50"
                >
                  削除
                </button>
              </li>
            ))}
          </ul>
        )}

        {pendingDeleteId && (
          <div className="mt-3 p-4 rounded-lg bg-red-50 border border-red-200 space-y-3">
            <p className="text-sm text-red-800">
              このパスキーを削除しますか？ 他のログイン方法（GoogleログインやAPIキー）が使えることを確認してください。
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDelete(pendingDeleteId)}
                className="px-3.5 py-2 text-xs font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50"
              >
                削除する
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingDeleteId(null)}
                className="px-3.5 py-2 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
              >
                キャンセル
              </button>
            </div>
          </div>
        )}
      </section>

      {/* セッション管理 */}
      <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
        <div>
          <h2 className="text-base font-semibold text-gray-900">ログインセッション管理</h2>
          <p className="text-xs text-gray-500 mt-1">
            PC・スマホなど、すべての端末のログイン状態を一括で無効化します（端末を紛失したときなどに使えます）。
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleLogoutAll()}
          className="px-4 py-2 text-sm font-medium text-red-600 border border-red-300 rounded-lg hover:bg-red-50 disabled:opacity-50"
        >
          すべての端末からログアウト
        </button>
      </section>
    </div>
  )
}
