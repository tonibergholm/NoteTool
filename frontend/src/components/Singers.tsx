import { useEffect, useState } from 'react'
import { Copy, KeyRound } from 'lucide-react'
import { base } from '../paths'

type Member = { id: string; name: string; createdAt: string }
type Api = <T>(path: string, method?: string, body?: unknown) => Promise<T>
export function Singers({ api }: { api: Api }) {
  const [members, setMembers] = useState<Member[]>([])
  const [name, setName] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [invitation, setInvitation] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    let active = true
    void api<Member[]>('/api/singers')
      .then((data) => {
        if (active) setMembers(data)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
      .finally(() => {
        if (active) setBusy(false)
      })
    return () => {
      active = false
    }
  }, [api])
  async function change(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
      setConfirm('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="space-y-4 pt-4 text-sm">
      <h3 className="text-lg font-bold">Singer keys</h3>
      <p>
        Each key opens published songs. Drafts and editing stay private. Use a first name or
        nickname so you can find the right key later.
      </p>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {invitation ? (
        <div className="p-4 rounded-xl bg-brand-50 space-y-3">
          <strong>Private key for {name.trim()}</strong>
          <p>
            Copy this now and send it privately. Once closed, the key cannot be shown again.
          </p>
          <textarea
            readOnly
            aria-label="Private invitation"
            className="field font-mono"
            rows={3}
            value={invitation}
            onFocus={(e) => e.target.select()}
          />
          <div className="flex items-center gap-4">
            <button
              className="inline-flex items-center gap-2 rounded-xl bg-brand-600 text-white px-4 py-3 font-semibold"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(invitation)
                  setCopied(true)
                  setError('')
                } catch {
                  setError('Select the invitation text and copy it manually.')
                }
              }}
            >
              <Copy size={16} />
              {copied ? 'Copied' : 'Copy invitation'}
            </button>
            <button
              className="py-3 px-2 font-semibold"
              onClick={() => {
                setInvitation('')
                setName('')
                setCopied(false)
                setError('')
              }}
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void change(async () => {
              const result = await api<{ code: string; members: Member[] }>(
                '/api/singers',
                'POST',
                { name }
              )
              setMembers(result.members)
              setInvitation(
                'Choir Noter\n' + location.origin + base + '\nKuoroavain\n' + result.code
              )
            })
          }}
        >
          <input
            aria-label="Singer name"
            required
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Singer name"
            className="field min-w-0 flex-1"
            disabled={busy}
          />
          <button
            className="inline-flex gap-2 items-center bg-brand-600 rounded-xl text-white font-semibold px-4 py-3"
            disabled={busy || !name.trim()}
          >
            <KeyRound size={17} />
            Create key
          </button>
        </form>
      )}
      <p className="kicker">Active singer keys · {members.length}</p>
      {members.map((m) => (
        <div key={m.id} className="border-t border-border pt-2">
          <div className="flex gap-2 items-center">
            <div className="flex-1 min-w-0 break-words">
              <strong>{m.name}</strong>
              <small className="block text-muted">
                Created {new Date(m.createdAt).toLocaleDateString()}
              </small>
            </div>
            <button
              className="text-red-700 px-2 py-3"
              disabled={busy || !!invitation}
              aria-label={'Revoke ' + m.name}
              onClick={() => setConfirm(m.id)}
            >
              Revoke
            </button>
          </div>
          {confirm === m.id && (
            <div className="bg-paper rounded-xl p-3">
              <p>
                End online access for {m.name} on all devices? Offline copies will stay on
                their devices.
              </p>
              <button
                className="text-red-700 font-semibold py-3"
                disabled={busy}
                onClick={() =>
                  void change(async () =>
                    setMembers(await api<Member[]>('/api/singers/' + m.id, 'DELETE'))
                  )
                }
              >
                Revoke key
              </button>
              <button className="px-4 py-3" disabled={busy} onClick={() => setConfirm('')}>
                Cancel
              </button>
            </div>
          )}
        </div>
      ))}
      <p className="text-muted">
        This list shows keys created here. The original server keys are managed separately.
      </p>
    </section>
  )
}
