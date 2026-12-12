import { useEffect, useState } from 'react'
import type {
  AccidentalChoice,
  EditableNoteType,
  NewEditPatch,
  NormalizedNote,
  NormalizedPart,
  PitchStep
} from '@notetool/shared'
import { ArrowDown, ArrowUp, RotateCcw, X } from 'lucide-react'

interface EditInspectorProps {
  note: NormalizedNote | null
  parts: NormalizedPart[]
  patchCount: number
  isSaving: boolean
  error: string | null
  onApplyPatch: (patch: NewEditPatch) => Promise<void>
  onUndoLast: () => Promise<void>
  onClose: () => void
}

const SEMITONE_TABLE: Array<{ step: PitchStep; alter: number; acc: AccidentalChoice }> = [
  { step: 'C', alter: 0, acc: 'none' },
  { step: 'C', alter: 1, acc: 'sharp' },
  { step: 'D', alter: 0, acc: 'none' },
  { step: 'E', alter: -1, acc: 'flat' },
  { step: 'E', alter: 0, acc: 'none' },
  { step: 'F', alter: 0, acc: 'none' },
  { step: 'F', alter: 1, acc: 'sharp' },
  { step: 'G', alter: 0, acc: 'none' },
  { step: 'G', alter: 1, acc: 'sharp' },
  { step: 'A', alter: 0, acc: 'none' },
  { step: 'B', alter: -1, acc: 'flat' },
  { step: 'B', alter: 0, acc: 'none' }
]

const DURATION_OPTIONS: Array<{ type: EditableNoteType; label: string }> = [
  { type: 'whole', label: 'Whole' },
  { type: 'half', label: 'Half' },
  { type: 'quarter', label: 'Quarter' },
  { type: 'eighth', label: '8th' },
  { type: '16th', label: '16th' }
]

function formatPitchLabel(note: NormalizedNote): string {
  if (note.isRest || !note.pitch) return 'Rest'
  const acc =
    note.pitch.alter === 1
      ? '♯'
      : note.pitch.alter === -1
        ? '♭'
        : note.accidental === 'natural'
          ? '♮'
          : ''
  return `${note.pitch.step}${acc}${note.pitch.octave}`
}

function normalizeNoteType(raw?: string): EditableNoteType {
  if (
    raw === 'whole' ||
    raw === 'half' ||
    raw === 'quarter' ||
    raw === 'eighth' ||
    raw === '16th'
  ) {
    return raw
  }
  return 'quarter'
}

export function EditInspector({
  note,
  parts,
  patchCount,
  isSaving,
  error,
  onApplyPatch,
  onUndoLast,
  onClose
}: EditInspectorProps) {
  const [lyricDraft, setLyricDraft] = useState('')
  const [targetPartId, setTargetPartId] = useState('')

  useEffect(() => {
    if (note) {
      setLyricDraft(note.lyric ?? '')
      setTargetPartId(note.partId)
    }
  }, [note])

  if (!note) return null

  const partName = parts.find((p) => p.id === note.partId)?.name ?? note.partId
  const currentType = normalizeNoteType(note.type)
  const currentDotted = note.dots > 0

  const shiftSemitones = async (delta: number) => {
    if (note.isRest || note.writtenMidi === undefined) return
    const nextMidi = Math.max(24, Math.min(108, note.writtenMidi + delta))
    const octave = Math.floor(nextMidi / 12) - 1
    const pc = ((nextMidi % 12) + 12) % 12
    const entry = SEMITONE_TABLE[pc]
    await onApplyPatch({
      type: 'update_pitch',
      noteId: note.id,
      step: entry.step,
      alter: entry.alter,
      octave,
      accidental: entry.acc
    })
  }

  const setAccidental = async (choice: AccidentalChoice) => {
    if (note.isRest || !note.pitch) return
    const nextAlter =
      choice === 'sharp' ? 1 : choice === 'flat' ? -1 : 0
    await onApplyPatch({
      type: 'update_pitch',
      noteId: note.id,
      step: note.pitch.step,
      alter: nextAlter,
      octave: note.pitch.octave,
      accidental: choice
    })
  }

  const content = (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2 pb-2 border-b border-border">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-muted">
            {partName} • Bar {note.measureNumber}
          </div>
          <div className="text-lg font-bold text-ink">
            {formatPitchLabel(note)}{' '}
            <span className="text-sm font-normal text-muted">
              ({note.durationQuarters}q)
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close note inspector"
          className="h-11 w-11 rounded-lg hover:bg-paper inline-flex items-center justify-center text-muted"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs font-medium text-red-800">
          {error}
        </div>
      )}

      {/* Pitch Section */}
      {!note.isRest && note.pitch && (
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted">
            Pitch &amp; Accidental
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void shiftSemitones(-12)}
              className="min-h-[44px] rounded-lg border border-border bg-paper hover:bg-stone-100 text-xs font-bold text-ink disabled:opacity-40"
            >
              -8va
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void shiftSemitones(-1)}
              className="min-h-[44px] rounded-lg border border-border bg-paper hover:bg-stone-100 text-xs font-bold text-ink inline-flex items-center justify-center gap-1 disabled:opacity-40"
            >
              <ArrowDown className="h-3.5 w-3.5" />
              <span>1/2</span>
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void shiftSemitones(1)}
              className="min-h-[44px] rounded-lg border border-border bg-paper hover:bg-stone-100 text-xs font-bold text-ink inline-flex items-center justify-center gap-1 disabled:opacity-40"
            >
              <ArrowUp className="h-3.5 w-3.5" />
              <span>1/2</span>
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void shiftSemitones(12)}
              className="min-h-[44px] rounded-lg border border-border bg-paper hover:bg-stone-100 text-xs font-bold text-ink disabled:opacity-40"
            >
              +8va
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {(
              [
                { id: 'flat', label: '♭ Flat' },
                { id: 'natural', label: '♮ Nat' },
                { id: 'sharp', label: '♯ Sharp' },
                { id: 'none', label: 'Clear' }
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={isSaving}
                onClick={() => void setAccidental(item.id)}
                className="min-h-[44px] rounded-lg border border-border bg-surface hover:bg-paper text-xs font-semibold text-ink disabled:opacity-40"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Duration Section */}
      <div className="space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted">
          Duration
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {DURATION_OPTIONS.map((opt) => {
            const active = currentType === opt.type
            return (
              <button
                key={opt.type}
                type="button"
                disabled={isSaving}
                onClick={() =>
                  void onApplyPatch({
                    type: 'update_duration',
                    noteId: note.id,
                    noteType: opt.type,
                    dots: currentDotted ? 1 : 0
                  })
                }
                className={`min-h-[44px] rounded-lg border text-xs font-semibold transition-colors disabled:opacity-40 ${
                  active
                    ? 'bg-brand-600 border-brand-600 text-white'
                    : 'bg-paper border-border text-ink hover:bg-stone-100'
                }`}
              >
                {opt.label}
              </button>
            )
          })}
          <button
            type="button"
            disabled={isSaving}
            onClick={() =>
              void onApplyPatch({
                type: 'update_duration',
                noteId: note.id,
                noteType: currentType,
                dots: currentDotted ? 0 : 1
              })
            }
            className={`min-h-[44px] rounded-lg border text-xs font-semibold transition-colors disabled:opacity-40 ${
              currentDotted
                ? 'bg-mypart-500 border-mypart-500 text-white'
                : 'bg-paper border-border text-ink hover:bg-stone-100'
            }`}
          >
            Dotted (.)
          </button>
        </div>
      </div>

      {/* Lyric Section */}
      {!note.isRest && (
        <div className="space-y-2">
          <label
            htmlFor="lyric-syllable-input"
            className="block text-xs font-semibold uppercase tracking-wide text-muted"
          >
            Lyric Syllable
          </label>
          <div className="flex gap-2">
            <input
              id="lyric-syllable-input"
              type="text"
              value={lyricDraft}
              onChange={(e) => setLyricDraft(e.target.value)}
              placeholder="e.g. Jin-"
              className="flex-1 min-h-[44px] rounded-lg border border-border bg-paper px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
            <button
              type="button"
              disabled={isSaving}
              onClick={() =>
                void onApplyPatch({
                  type: 'update_lyric',
                  noteId: note.id,
                  text: lyricDraft
                })
              }
              className="min-h-[44px] px-4 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold disabled:opacity-40"
            >
              Save
            </button>
          </div>
        </div>
      )}

      {/* Reassign Part Section */}
      {!note.isRest && parts.length > 1 && (
        <div className="space-y-2">
          <label
            htmlFor="reassign-part-select"
            className="block text-xs font-semibold uppercase tracking-wide text-muted"
          >
            Move Note to Voice Part
          </label>
          <div className="flex gap-2">
            <select
              id="reassign-part-select"
              value={targetPartId}
              onChange={(e) => setTargetPartId(e.target.value)}
              className="flex-1 min-h-[44px] rounded-lg border border-border bg-paper px-3 text-sm text-ink"
            >
              {parts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={isSaving || targetPartId === note.partId}
              onClick={() =>
                void onApplyPatch({
                  type: 'reassign_part',
                  noteId: note.id,
                  targetPartId
                })
              }
              className="min-h-[44px] px-3.5 rounded-lg border border-border bg-surface hover:bg-paper text-xs font-semibold text-ink disabled:opacity-40"
            >
              Move
            </button>
          </div>
        </div>
      )}

      {/* Undo */}
      <div className="pt-2 border-t border-border flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={isSaving || patchCount === 0}
          onClick={() => void onUndoLast()}
          className="min-h-[44px] w-full rounded-xl border border-border bg-paper hover:bg-stone-100 text-xs font-semibold text-ink inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
        >
          <RotateCcw className="h-4 w-4" />
          <span>Undo Last Edit ({patchCount})</span>
        </button>
      </div>
    </div>
  )

  return (
    <>
      {/* Desktop right panel */}
      <aside className="hidden lg:block w-[320px] shrink-0 bg-surface border-l border-border p-4 overflow-y-auto">
        {content}
      </aside>

      {/* Tablet / Mobile bottom sheet */}
      <div className="lg:hidden fixed inset-x-0 bottom-0 z-30 bg-surface border-t-2 border-mypart-300 rounded-t-2xl shadow-2xl p-4 max-h-[65vh] overflow-y-auto">
        {content}
      </div>
    </>
  )
}
