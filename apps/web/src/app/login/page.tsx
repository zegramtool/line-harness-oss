'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  clearClientSession,
  establishSessionAfterLogin,
  getRememberDevicePreference,
  shouldPreferBearerAuth,
} from '@/lib/session-auth'

interface AuthMethods {
  google?: { enabled: boolean; loginUrl?: string }
  passkey?: { enabled: boolean }
  access?: { enabled: boolean; loginUrl?: string }
  apiKey?: boolean
}

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  oauth_state_invalid: 'Googleログインの有効期限が切れました。もう一度お試しください。',
  google_cancelled: 'Googleログインがキャンセルされました。',
  google_code_missing: 'Googleからの認証コードを取得できませんでした。',
  google_verify_failed: 'Googleアカウントの確認に失敗しました。',
  staff_unavailable: 'このアカウントは無効化されているか、同じメールアドレスが重複登録されています。',
  email_not_registered: 'このGoogleアカウントはスタッフとして登録されていません。管理者にメールアドレスの登録を依頼してください。',
}

function sanitizeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/chats'
  return raw
}

export default function LoginPage() {
  const [apiKey, setApiKey] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [statusMessage, setStatusMessage] = useState('')
  const [rememberDevice, setRememberDevice] = useState(true)
  const [mobileAuth, setMobileAuth] = useState(false)
  const [methods, setMethods] = useState<AuthMethods>({ apiKey: true })
  const [passkeySupported, setPasskeySupported] = useState(false)
  const exchangeStarted = useRef(false)
  const router = useRouter()

  useEffect(() => {
    const mobile = shouldPreferBearerAuth()
    const remember = getRememberDevicePreference()
    setMobileAuth(mobile)
    setRememberDevice(remember)
    setPasskeySupported(typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined')

    // Read error query param (e.g. redirected back from Google OAuth)
    const search = new URLSearchParams(window.location.search)
    const authError = search.get('auth_error')
    if (authError) {
      setError(AUTH_ERROR_MESSAGES[authError] ?? 'ログインに失敗しました。')
      const cleaned = new URL(window.location.href)
      cleaned.searchParams.delete('auth_error')
      window.history.replaceState(null, '', cleaned.pathname + cleaned.search)
    }

    const apiUrl = process.env.NEXT_PUBLIC_API_URL
    if (!apiUrl) return

    // Discover enabled login methods
    let cancelled = false
    fetch(`${apiUrl}/api/auth/methods`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: AuthMethods | null) => {
        if (!cancelled && data) setMethods(data)
      })
      .catch(() => {
        // Keep API key fallback
      })

    // Handle Google OAuth one-time exchange code from URL fragment (#google_code=...)
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const googleCode = hashParams.get('google_code')
    if (googleCode && !exchangeStarted.current) {
      exchangeStarted.current = true
      const nextPath = sanitizeNextPath(hashParams.get('next'))
      const persist = hashParams.get('remember') !== '0'
      // Remove code from address bar / history immediately
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
      setLoading(true)
      setStatusMessage('Googleアカウントを確認しています...')
      setError('')

      fetch(`${apiUrl}/api/auth/google/exchange`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: googleCode,
          preferBearer: mobile,
        }),
      })
        .then(async (res) => {
          const data = await res.json().catch(() => ({}))
          if (!res.ok || !data?.success) {
            throw new Error(data?.error || 'Googleログインの完了に失敗しました')
          }
          await establishSessionAfterLogin(apiUrl, '', data, { persistBearer: persist })
          router.replace(nextPath)
        })
        .catch((err) => {
          clearClientSession()
          setStatusMessage('')
          setError(err instanceof Error ? err.message : 'Googleログインに失敗しました')
          setLoading(false)
        })
    }

    return () => {
      cancelled = true
    }
  }, [router])

  const handleApiKeyLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    setStatusMessage('')

    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL
      if (!apiUrl) {
        setError('NEXT_PUBLIC_API_URL is not set in build env')
        setLoading(false)
        return
      }

      const trimmedKey = apiKey.trim()
      const res = await fetch(`${apiUrl}/api/auth/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: trimmedKey,
          preferBearer: shouldPreferBearerAuth(),
        }),
      })

      if (res.status === 401) {
        setError('APIキーが正しくありません')
        return
      }

      if (!res.ok) {
        let message = 'ログインに失敗しました'
        try {
          const data = await res.json()
          if (data?.error) message = data.error
        } catch {
          // keep default
        }
        setError(message)
        return
      }

      const loginData = await res.json()
      await establishSessionAfterLogin(apiUrl, trimmedKey, loginData, {
        persistBearer: rememberDevice,
      })
      router.push('/chats')
    } catch (err) {
      clearClientSession()
      setError(err instanceof Error ? err.message : '接続に失敗しました')
    } finally {
      setLoading(false)
    }
  }

  const handleGoogleLogin = () => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL
    if (!apiUrl || !methods.google?.loginUrl) return
    const url = new URL(`${apiUrl}${methods.google.loginUrl}`)
    url.searchParams.set('next', '/chats')
    url.searchParams.set('origin', window.location.origin)
    url.searchParams.set('remember', rememberDevice ? '1' : '0')
    window.location.href = url.toString()
  }

  const handlePasskeyLogin = async () => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL
    if (!apiUrl) {
      setError('NEXT_PUBLIC_API_URL is not set in build env')
      return
    }
    setLoading(true)
    setError('')
    setStatusMessage('パスキーで認証しています...')
    try {
      const { startAuthentication } = await import('@simplewebauthn/browser')
      const optRes = await fetch(`${apiUrl}/api/auth/passkeys/login/options`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      const optData = await optRes.json().catch(() => ({}))
      if (!optRes.ok || !optData?.data?.options) {
        throw new Error(optData?.error || 'パスキー認証を開始できませんでした')
      }

      const assertion = await startAuthentication({ optionsJSON: optData.data.options })
      const verifyRes = await fetch(`${apiUrl}/api/auth/passkeys/login/verify`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: optData.data.challengeId,
          response: assertion,
          preferBearer: shouldPreferBearerAuth(),
        }),
      })
      const verifyData = await verifyRes.json().catch(() => ({}))
      if (!verifyRes.ok || !verifyData?.success) {
        throw new Error(verifyData?.error || 'パスキー認証に失敗しました')
      }

      await establishSessionAfterLogin(apiUrl, '', verifyData, {
        persistBearer: rememberDevice,
      })
      router.push('/chats')
    } catch (err) {
      clearClientSession()
      setStatusMessage('')
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setError('パスキー認証がキャンセルされました')
      } else {
        setError(err instanceof Error ? err.message : 'パスキーログインに失敗しました')
      }
    } finally {
      setLoading(false)
    }
  }

  const showGoogle = Boolean(methods.google?.enabled)
  const showPasskey = Boolean(methods.passkey?.enabled && passkeySupported)
  const showAccess = Boolean(methods.access?.enabled && methods.access.loginUrl)
  const hasQuickLogin = showGoogle || showPasskey || showAccess
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || ''

  return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{ backgroundColor: '#06C755' }}>
      <div className="bg-white rounded-2xl shadow-xl p-8 w-full max-w-sm">
        <div className="text-center mb-6">
          <div
            className="w-12 h-12 rounded-xl flex items-center justify-center text-white font-bold text-lg mx-auto mb-3"
            style={{ backgroundColor: '#06C755' }}
          >
            H
          </div>
          <h1 className="text-xl font-bold text-gray-900">L Harness</h1>
          <p className="text-sm text-gray-500 mt-1">管理画面にログイン</p>
        </div>

        {statusMessage && (
          <div className="mb-4 px-3 py-2.5 rounded-lg bg-green-50 border border-green-200 text-sm text-green-800">
            {statusMessage}
          </div>
        )}

        {error && (
          <div className="mb-4 px-3 py-2.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}

        {hasQuickLogin && (
          <div className="space-y-2.5 mb-5">
            {showGoogle && (
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleLogin}
                className="w-full py-2.5 px-4 bg-white border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors flex items-center justify-center gap-2.5 disabled:opacity-50"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                </svg>
                Google でログイン
              </button>
            )}

            {showPasskey && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void handlePasskeyLogin()}
                className="w-full py-2.5 px-4 bg-gray-900 text-white rounded-lg text-sm font-medium hover:bg-gray-800 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                </svg>
                パスキーでログイン（顔・指紋）
              </button>
            )}

            {showAccess && (
              <a
                href={`${apiUrl}${methods.access?.loginUrl}?next=/chats`}
                className="block w-full py-2.5 px-4 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 text-center hover:bg-gray-50 transition-colors"
              >
                Cloudflare Access でログイン
              </a>
            )}

            <div className="relative py-2">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-gray-200" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-white px-2 text-gray-400">または API キーでログイン</span>
              </div>
            </div>
          </div>
        )}

        <form onSubmit={handleApiKeyLogin}>
          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-700 mb-1">API Key</label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="APIキーを入力"
              className="w-full px-4 py-3 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
            />
          </div>

          {mobileAuth && (
            <label className="mb-4 flex items-start gap-2 text-sm text-gray-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberDevice}
                onChange={(e) => setRememberDevice(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-500"
              />
              <span>
                この端末に記憶する
                <span className="block text-xs text-gray-500 mt-0.5">
                  最大7日。タブを閉じても入り直さなくて大丈夫です。ログアウトで消えます。
                </span>
              </span>
            </label>
          )}

          <button
            type="submit"
            disabled={loading || !apiKey.trim()}
            className="w-full py-3 text-white font-medium rounded-lg transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: '#06C755' }}
          >
            {loading ? 'ログイン中...' : 'ログイン'}
          </button>
        </form>

        <p className="text-xs text-gray-400 mt-4 leading-relaxed">
          {mobileAuth
            ? 'iPhone / Android では Cookie の代わりにセッショントークンで認証します。APIキー自体は端末に保存しません。'
            : 'PC では HttpOnly Cookie で最大7日ログインが維持されます。'}
        </p>
      </div>
    </div>
  )
}
