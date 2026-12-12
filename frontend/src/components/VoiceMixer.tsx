import { SoundPicker, type SoundProps } from './SoundPicker'
import { useState } from 'react'
import type { NormalizedPart } from '@notetool/shared'
import { Check, Pencil, Star, Volume2, VolumeX, X } from 'lucide-react'
import type { PartMixSettings } from '../audio/audio-provider'

export type MixPreset = 'my-loud' | 'my-solo' | 'my-muted' | 'balanced'

interface VoiceMixerProps extends SoundProps {
  drawerOnly: boolean
  parts: NormalizedPart[]
  myPartId: string | null
  partMix: Record<string, PartMixSettings>
  smplrStatus: 'idle' | 'loading' | 'ready' | 'fallback'
  isMobileOpen: boolean
  onCloseMobile: () => void
  onSelectMyPart: (partId: string) => void
  onApplyPreset: (preset: MixPreset) => void
  onUpdatePartMix: (partId: string, partial: Partial<PartMixSettings>) => void
  onRenamePart?: (partId: string, name: string) => Promise<void>
}

const PART_COLORS = [
  '#4338CA',
  '#0284C7',
  '#059669',
  '#D97706',
  '#DC2626',
  '#9333EA',
  '#0D9488',
  '#4F46E5'
]

function cycleOctave(current: -1 | 0 | 1): -1 | 0 | 1 {
  if (current === 0) return -1
  if (current === -1) return 1
  return 0
}

export function VoiceMixer({
  drawerOnly,
  parts,
  myPartId,
  partMix,
  room,
  onRoomChange,
  soundMode,
  onSoundModeChange,
  smplrStatus,
  isMobileOpen,
  onCloseMobile,
  onSelectMyPart,
  onApplyPreset,
  onUpdatePartMix,
  onRenamePart
}: VoiceMixerProps) {
  const [renamingPartId, setRenamingPartId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [renamingBusy, setRenamingBusy] = useState(false)

  const commitRename = async () => {
    if (!renamingPartId || !onRenamePart) return
    const clean = renameDraft.trim()
    if (!clean) {
      setRenamingPartId(null)
      return
    }
    setRenamingBusy(true)
    try {
      await onRenamePart(renamingPartId, clean)
      setRenamingPartId(null)
    } finally {
      setRenamingBusy(false)
    }
  }
  const body = (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-border flex items-center justify-between">
        <div>
          <h2 className="font-bold text-base text-ink">Voice Mixer</h2>
          <p className="text-xs text-muted">
            Tap ★ to mark your part
            {['piano', 'focus-piano'].includes(soundMode) &&
              smplrStatus === 'loading' &&
              ' · Loading piano…'}
          </p>
          <div className="mt-2">
            <SoundPicker
              room={room}
              onRoomChange={onRoomChange}
              soundMode={soundMode}
              onSoundModeChange={onSoundModeChange}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close voice mixer"
          hidden={!isMobileOpen}
          className="min-h-[44px] min-w-[44px] rounded-lg hover:bg-paper text-ink"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* My Part Selector + Practice Presets */}
      <div className="p-3.5 border-b border-border bg-paper/60 space-y-3">
        <div>
          <label
            htmlFor="my-part-select"
            className="block text-xs font-semibold uppercase tracking-wide text-muted mb-1"
          >
            My Voice Part
          </label>
          <select
            id="my-part-select"
            value={myPartId ?? ''}
            onChange={(e) => onSelectMyPart(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-mypart-300 bg-mypart-50 px-3 text-sm font-bold text-mypart-700 focus:outline-none focus:ring-2 focus:ring-mypart-500"
          >
            {parts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.abbreviation ? ` (${p.abbreviation})` : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onApplyPreset('my-loud')}
            className="min-h-[44px] px-2.5 rounded-xl bg-mypart-500 hover:bg-amber-600 text-white text-xs font-semibold shadow-sm transition-colors"
          >
            My Part Loud
          </button>
          <button
            type="button"
            onClick={() => onApplyPreset('my-solo')}
            className="min-h-[44px] px-2.5 rounded-xl bg-surface hover:bg-paper border border-border text-ink text-xs font-semibold"
          >
            Solo My Part
          </button>
          <button
            type="button"
            onClick={() => onApplyPreset('my-muted')}
            className="min-h-[44px] px-2.5 rounded-xl bg-surface hover:bg-paper border border-border text-ink text-xs font-semibold"
          >
            Mute My Part
          </button>
          <button
            type="button"
            onClick={() => onApplyPreset('balanced')}
            className="min-h-[44px] px-2.5 rounded-xl bg-surface hover:bg-paper border border-border text-ink text-xs font-semibold"
          >
            All Balanced
          </button>
        </div>
      </div>

      {/* Part Faders */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {parts.map((part, idx) => {
          const isMyPart = part.id === myPartId
          const mix = partMix[part.id] ?? {
            gain: 0.75,
            muted: false,
            solo: false,
            octaveShift: 0
          }
          const color = PART_COLORS[idx % PART_COLORS.length]

          return (
            <div
              key={part.id}
              className={`rounded-xl border p-2.5 transition-colors ${
                isMyPart
                  ? 'bg-mypart-50 border-mypart-300 shadow-sm'
                  : 'bg-surface border-border'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                {renamingPartId === part.id ? (
                  <div className="flex items-center gap-1 flex-1 min-w-0">
                    <input
                      type="text"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void commitRename()
                        if (e.key === 'Escape') setRenamingPartId(null)
                      }}
                      autoFocus
                      disabled={renamingBusy}
                      aria-label="New voice part name"
                      className="min-h-[38px] w-full rounded-lg border border-brand-500 bg-surface px-2 text-sm font-semibold text-ink focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={renamingBusy}
                      onClick={() => void commitRename()}
                      aria-label="Save voice name"
                      className="h-10 w-10 rounded-lg bg-brand-600 text-white inline-flex items-center justify-center shrink-0"
                    >
                      <Check className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenamingPartId(null)}
                      aria-label="Cancel rename"
                      className="h-10 w-10 rounded-lg border border-border bg-paper text-muted inline-flex items-center justify-center shrink-0"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onSelectMyPart(part.id)}
                      className="flex items-center gap-2 text-left min-w-0 flex-1 py-1"
                      title="Set as My Part"
                    >
                      <span
                        className="h-3 w-3 rounded-full shrink-0"
                        style={{ backgroundColor: color }}
                      />
                      <span className="font-semibold text-sm text-ink truncate">
                        {part.name}
                      </span>
                      {part.defaultClef === 'treble-8vb' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-paper border border-border text-muted font-mono shrink-0">
                          8vb
                        </span>
                      )}
                      <Star
                        className={`h-4 w-4 shrink-0 ${
                          isMyPart ? 'fill-mypart-500 text-mypart-500' : 'text-stone-300'
                        }`}
                      />
                    </button>
                    {onRenamePart && (
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingPartId(part.id)
                          setRenameDraft(part.name)
                        }}
                        aria-label={`Rename ${part.name}`}
                        title="Rename voice part"
                        className="h-9 w-9 rounded-lg hover:bg-paper text-muted hover:text-ink inline-flex items-center justify-center shrink-0"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onUpdatePartMix(part.id, { muted: !mix.muted })}
                    aria-label={`Mute ${part.name}`}
                    aria-pressed={mix.muted}
                    className={`h-11 w-11 rounded-lg border text-xs font-bold inline-flex items-center justify-center transition-colors ${
                      mix.muted
                        ? 'bg-red-600 border-red-600 text-white'
                        : 'bg-paper border-border text-ink hover:bg-stone-100'
                    }`}
                  >
                    {mix.muted ? <VolumeX className="h-4 w-4" /> : <span>M</span>}
                  </button>

                  <button
                    type="button"
                    onClick={() => onUpdatePartMix(part.id, { solo: !mix.solo })}
                    aria-label={`Solo ${part.name}`}
                    aria-pressed={mix.solo}
                    className={`h-11 w-11 rounded-lg border text-xs font-bold inline-flex items-center justify-center transition-colors ${
                      mix.solo
                        ? 'bg-brand-600 border-brand-600 text-white'
                        : 'bg-paper border-border text-ink hover:bg-stone-100'
                    }`}
                  >
                    S
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePartMix(part.id, {
                        octaveShift: cycleOctave(mix.octaveShift)
                      })
                    }
                    title="Tap to shift playback octave (-1 / 0 / +1)"
                    className={`h-11 px-2.5 rounded-lg border text-xs font-mono font-bold inline-flex items-center justify-center transition-colors ${
                      mix.octaveShift !== 0
                        ? 'bg-indigo-100 border-indigo-400 text-indigo-800'
                        : 'bg-paper border-border text-muted hover:bg-stone-100'
                    }`}
                  >
                    {mix.octaveShift === 0 ? '8va' : mix.octaveShift > 0 ? '+8' : '-8'}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Volume2 className="h-4 w-4 text-muted shrink-0" />
                <input
                  aria-label={`${part.name} volume`}
                  type="range"
                  min={0}
                  max={1.3}
                  step={0.05}
                  value={mix.muted ? 0 : mix.gain}
                  onChange={(e) =>
                    onUpdatePartMix(part.id, {
                      gain: Number(e.target.value),
                      muted: false
                    })
                  }
                  className={`choir-slider flex-1 ${isMyPart ? 'mypart-slider' : ''}`}
                />
                <span className="text-xs font-mono text-muted w-9 text-right">
                  {mix.muted ? '0%' : `${Math.round(mix.gain * 100)}%`}
                </span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )

  return (
    <>
      {/* Desktop sidebar */}
      {!drawerOnly && !isMobileOpen && (
        <aside className="hidden lg:flex lg:w-[320px] shrink-0 bg-surface border-r border-border flex-col">
          {body}
        </aside>
      )}

      {/* Tablet / Mobile slide-over drawer */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-40 flex">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[88vw] max-w-[360px] bg-surface h-full shadow-2xl border-r border-border flex flex-col">
            {body}
          </aside>
        </div>
      )}
    </>
  )
}
