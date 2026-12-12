import { useState } from 'react'
import { Music2 } from 'lucide-react'
import { localFetch } from './paths'

export function Login() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <main lang="fi" className="min-h-screen flex items-center justify-center bg-paper px-5">
      <form
        className="rounded-2xl bg-white border border-border p-8 shadow-lg w-full max-w-sm grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          const code = new FormData(e.currentTarget).get('code')
          setBusy(true)
          try {
            const res = await localFetch('/api/login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ code })
            })
            if (res.ok) {
              location.reload()
              return
            }
            setError(
              res.status === 401 ? 'Tarkista kuoroavain.' : 'Yritä hetken kuluttua uudelleen.'
            )
          } catch {
            setError('Tarkista verkkoyhteys.')
          }
          setBusy(false)
        }}
      >
        <Music2 size={44} className="bg-brand-600 text-white rounded-xl p-2" />
        <h1 className="text-3xl font-bold">Choir Noter</h1>
        <p className="text-muted">Kirjaudu omalla kuoroavaimellasi.</p>
        <input
          className="border border-border rounded-xl p-3"
          required
          name="code"
          type="password"
          placeholder="Kuoroavain"
          aria-label="Kuoroavain"
          autoComplete="current-password"
        />
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        <button
          disabled={busy}
          className="p-3 bg-brand-600 rounded-xl text-white font-semibold"
        >
          Kirjaudu sisään →
        </button>
      </form>
    </main>
  )
}
