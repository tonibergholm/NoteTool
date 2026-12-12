import { useState } from 'react'
import type { NormalizedScore } from '@notetool/shared'
import {
  Check,
  Minus,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  Sliders,
  Square,
  Timer,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react'
import type { PlaybackSnapshot, SoundMode } from '../audio/audio-provider'

interface TransportBarProps {
  score: NormalizedScore | null
  snapshot: PlaybackSnapshot
  tempoScale: number
  startMeasure: number
  endMeasure: number
  loopEnabled: boolean
  metronomeEnabled: boolean
  countInEnabled: boolean
  soundMode: SoundMode
  zoom: number
  myPartLabel: string | null
  onPlayPause: () => void
  onStop: () => void
  onTempoScaleChange: (next: number) => void
  onSetBaseTempo?: (bpm: number) => Promise<void> | void
  onLoopRangeChange: (start: number, end: number) => void
  onToggleLoop: () => void
  onToggleMetronome: () => void
  onToggleCountIn: () => void
  onSoundModeChange: (mode: SoundMode) => void
  onZoomChange: (nextZoom: number) => void
  onOpenMobileMixer: () => void
}

export function TransportBar({
  score,
  snapshot,
  tempoScale,
  startMeasure,
  endMeasure,
  loopEnabled,
  metronomeEnabled,
  countInEnabled,
  soundMode,
  zoom,
  myPartLabel,
  onPlayPause,
  onStop,
  onTempoScaleChange,
  onSetBaseTempo,
  onLoopRangeChange,
  onToggleLoop,
  onToggleMetronome,
  onToggleCountIn,
  onSoundModeChange,
  onZoomChange,
  onOpenMobileMixer
}: TransportBarProps) {
  const isPlaying = snapshot.status === 'playing'
  const totalMeasures = score?.measures.length ?? 1
  const activeMeasureMeta =
    score?.measures.find((m) => m.measureNumber === snapshot.currentMeasure) ??
    score?.measures[0]
  const baseTempo = activeMeasureMeta?.tempoBpm ?? score?.defaultTempoBpm ?? 120
  const effectiveBpm = Math.round(baseTempo * tempoScale)
  const meterLabel = activeMeasureMeta
    ? `${activeMeasureMeta.beats}/${activeMeasureMeta.beatType}`
    : '4/4'

  const [editingBpm, setEditingBpm] = useState(false)
  const [bpmDraft, setBpmDraft] = useState('')
  const [savingBpm, setSavingBpm] = useState(false)

  const handleOpenBpmEditor = () => {
    if (!score || !onSetBaseTempo) return
    setBpmDraft(String(Math.round(score.defaultTempoBpm)))
    setEditingBpm(true)
  }

  const handleSaveBaseBpm = async () => {
    if (!onSetBaseTempo) {
      setEditingBpm(false)
      return
    }
    const parsed = Math.round(Number(bpmDraft))
    if (!Number.isFinite(parsed) || parsed < 30 || parsed > 300) {
      return
    }
    setSavingBpm(true)
    try {
      await onSetBaseTempo(parsed)
      setEditingBpm(false)
    } finally {
      setSavingBpm(false)
    }
  }

  const measureOptions: number[] = []
  for (let m = 1; m <= totalMeasures; m += 1) {
    measureOptions.push(m)
  }

  return (
    <div className="sticky top-0 z-20 bg-surface/95 backdrop-blur border-b border-border px-3 sm:px-5 py-2 shadow-sm">
      <div className="max-w-[1600px] mx-auto flex flex-wrap items-center gap-2 sm:gap-3">
        {/* Play/Pause & Stop */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!score}
            onClick={onPlayPause}
            className="min-h-[44px] min-w-[104px] px-4 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-40 transition-colors"
          >
            {isPlaying ? (
              <>
                <Pause className="h-4 w-4" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4" />
                <span>{snapshot.status === 'paused' ? 'Resume' : 'Play'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={!score || snapshot.status === 'stopped'}
            onClick={onStop}
            aria-label="Stop playback"
            className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-border bg-paper hover:bg-amber-50 text-ink inline-flex items-center justify-center disabled:opacity-40"
          >
            <Square className="h-4 w-4" />
          </button>
        </div>

        {/* Live Bar + Meter pill */}
        <div className="min-h-[44px] px-3 rounded-xl bg-paper border border-border flex items-center gap-2 text-sm font-semibold">
          {snapshot.isCountIn ? (
            <span className="text-mypart-700 animate-pulse">
              Count-in (Bar {snapshot.currentMeasure})
            </span>
          ) : (
            <>
              <span className="text-ink">
                Bar {snapshot.currentMeasure} / {totalMeasures}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-surface border border-border text-xs font-mono text-muted">
                {meterLabel}
              </span>
            </>
          )}
        </div>

        {/* Tempo control (50% - 200% + clickable score base BPM) */}
        <div className="flex items-center gap-1.5 bg-paper border border-border rounded-xl px-2 py-1 min-h-[44px]">
          {editingBpm ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void handleSaveBaseBpm()
              }}
              className="flex items-center gap-1.5 px-1"
            >
              <span className="text-[11px] font-semibold text-muted whitespace-nowrap">
                100% =
              </span>
              <input
                type="number"
                min={30}
                max={300}
                step={1}
                autoFocus
                aria-label="Score base tempo BPM"
                value={bpmDraft}
                onChange={(e) => setBpmDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setEditingBpm(false)
                }}
                className="w-16 h-8 rounded-lg border border-brand-500 bg-surface px-2 text-xs font-bold text-ink text-center"
              />
              <span className="text-[11px] font-medium text-muted">BPM</span>
              <button
                type="submit"
                disabled={savingBpm}
                aria-label="Save base tempo"
                className="h-8 w-8 rounded-lg bg-brand-600 text-white inline-flex items-center justify-center hover:bg-brand-700 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setEditingBpm(false)}
                aria-label="Cancel base tempo edit"
                className="h-8 w-8 rounded-lg border border-border bg-surface text-muted inline-flex items-center justify-center hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </form>
          ) : (
            <>
              <button
                type="button"
                onClick={() =>
                  onTempoScaleChange(Math.max(0.5, Math.round((tempoScale - 0.05) * 100) / 100))
                }
                aria-label="Slow down tempo"
                className="h-9 w-9 rounded-lg hover:bg-surface inline-flex items-center justify-center text-ink"
              >
                <Minus className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={!score || !onSetBaseTempo}
                onClick={handleOpenBpmEditor}
                title="Click to edit the score's base tempo (100% BPM)"
                className="flex flex-col items-center min-w-[82px] px-1 py-0.5 rounded-lg hover:bg-surface transition-colors disabled:cursor-default"
              >
                <span className="text-xs font-bold text-ink leading-tight">
                  {Math.round(tempoScale * 100)}%
                </span>
                <span className="text-[11px] text-muted leading-tight inline-flex items-center gap-0.5">
                  <span>{effectiveBpm} BPM</span>
                  {score && onSetBaseTempo && <Pencil className="h-2.5 w-2.5 opacity-60" />}
                </span>
              </button>
              <input
                aria-label="Tempo percentage"
                type="range"
                min={0.5}
                max={2.0}
                step={0.05}
                value={tempoScale}
                onChange={(e) => onTempoScaleChange(Number(e.target.value))}
                className="choir-slider hidden sm:block w-24"
              />
              <button
                type="button"
                onClick={() =>
                  onTempoScaleChange(Math.min(2.0, Math.round((tempoScale + 0.05) * 100) / 100))
                }
                aria-label="Speed up tempo"
                className="h-9 w-9 rounded-lg hover:bg-surface inline-flex items-center justify-center text-ink"
              >
                <Plus className="h-4 w-4" />
              </button>
            </>
          )}
        </div>

        {/* A-B Loop */}
        <div className="flex items-center gap-1 bg-paper border border-border rounded-xl px-2 py-1 min-h-[44px]">
          <button
            type="button"
            onClick={onToggleLoop}
            aria-pressed={loopEnabled}
            className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-colors ${
              loopEnabled
                ? 'bg-brand-600 text-white'
                : 'text-ink hover:bg-surface'
            }`}
          >
            <Repeat className="h-3.5 w-3.5" />
            <span>Loop</span>
          </button>

          <select
            aria-label="Loop start bar"
            value={startMeasure}
            onChange={(e) => {
              const s = Number(e.target.value)
              onLoopRangeChange(s, Math.max(s, endMeasure))
            }}
            className="h-9 rounded-lg bg-surface border border-border px-1.5 text-xs font-medium text-ink"
          >
            {measureOptions.map((m) => (
              <option key={`start-${m}`} value={m}>
                {m}
              </option>
            ))}
          </select>
          <span className="text-xs text-muted">–</span>
          <select
            aria-label="Loop end bar"
            value={endMeasure}
            onChange={(e) => {
              const end = Number(e.target.value)
              onLoopRangeChange(Math.min(startMeasure, end), end)
            }}
            className="h-9 rounded-lg bg-surface border border-border px-1.5 text-xs font-medium text-ink"
          >
            {measureOptions.map((m) => (
              <option key={`end-${m}`} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        {/* Metronome & Count-in */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleMetronome}
            aria-pressed={metronomeEnabled}
            className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              metronomeEnabled
                ? 'bg-emerald-600 border-emerald-600 text-white'
                : 'bg-paper border-border text-ink hover:bg-surface'
            }`}
          >
            <Timer className="h-4 w-4" />
            <span>Metronome</span>
          </button>

          <button
            type="button"
            onClick={onToggleCountIn}
            aria-pressed={countInEnabled}
            className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center transition-colors ${
              countInEnabled
                ? 'bg-brand-50 border-brand-500 text-brand-700'
                : 'bg-paper border-border text-muted hover:bg-surface'
            }`}
          >
            Count-in
          </button>
        </div>

        {/* Sound Mode */}
        <select
          aria-label="Playback sound mode"
          value={soundMode}
          onChange={(e) => onSoundModeChange(e.target.value as SoundMode)}
          className="min-h-[44px] rounded-xl border border-border bg-paper px-3 text-xs font-semibold text-ink"
        >
          <option value="focus-piano">Sound: My Part Piano</option>
          <option value="piano">Sound: Grand Piano</option>
          <option value="choir">Sound: Choir Voices</option>
          <option value="pure">Sound: Pure Tones</option>
        </select>

        {/* Score Zoom */}
        <div className="flex items-center gap-1 bg-paper border border-border rounded-xl px-1.5 min-h-[44px]">
          <button
            type="button"
            onClick={() => onZoomChange(Math.max(0.55, Math.round((zoom - 0.1) * 100) / 100))}
            aria-label="Zoom out score"
            className="h-9 w-9 rounded-lg hover:bg-surface inline-flex items-center justify-center"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span className="text-xs font-medium text-muted w-10 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => onZoomChange(Math.min(1.5, Math.round((zoom + 0.1) * 100) / 100))}
            aria-label="Zoom in score"
            className="h-9 w-9 rounded-lg hover:bg-surface inline-flex items-center justify-center"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
        </div>

        {/* Mobile/Tablet Voices Drawer Trigger (< lg) */}
        <button
          type="button"
          onClick={onOpenMobileMixer}
          className="lg:hidden min-h-[44px] px-3.5 rounded-xl bg-mypart-100 border border-mypart-300 text-mypart-700 text-xs font-bold inline-flex items-center gap-1.5 ml-auto"
        >
          <Sliders className="h-4 w-4" />
          <span>Voices{myPartLabel ? ` (${myPartLabel})` : ''}</span>
        </button>
      </div>
    </div>
  )
}
