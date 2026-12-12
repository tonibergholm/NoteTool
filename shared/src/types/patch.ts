import type { NormalizedScore, PitchStep } from './score.js'

export type AccidentalChoice = 'sharp' | 'flat' | 'natural' | 'none'

export type EditableNoteType = 'whole' | 'half' | 'quarter' | 'eighth' | '16th'

export interface UpdatePitchPatch {
  id: string
  createdAt: string
  type: 'update_pitch'
  noteId: string
  step: PitchStep
  alter: number
  octave: number
  accidental?: AccidentalChoice
  updateTiedChain?: boolean
}

export interface UpdateDurationPatch {
  id: string
  createdAt: string
  type: 'update_duration'
  noteId: string
  noteType: EditableNoteType
  dots: 0 | 1
}

export interface UpdateLyricPatch {
  id: string
  createdAt: string
  type: 'update_lyric'
  noteId: string
  text: string
}

export interface ReassignPartPatch {
  id: string
  createdAt: string
  type: 'reassign_part'
  noteId: string
  targetPartId: string
}

export interface RenamePartPatch {
  id: string
  createdAt: string
  type: 'rename_part'
  partId: string
  name: string
  abbreviation?: string
}

export interface SetTempoPatch {
  id: string
  createdAt: string
  type: 'set_tempo'
  tempoBpm: number
}

export interface MeterPatch {
  id: string
  createdAt: string
  type: 'set_meter'
  bar: number
  groups: number[]
  denominator: number
}

export type EditPatch =
  | MeterPatch
  | UpdatePitchPatch
  | UpdateDurationPatch
  | UpdateLyricPatch
  | ReassignPartPatch
  | RenamePartPatch
  | SetTempoPatch

export type NewEditPatch =
  | Omit<MeterPatch, 'id' | 'createdAt'>
  | Omit<UpdatePitchPatch, 'id' | 'createdAt'>
  | Omit<UpdateDurationPatch, 'id' | 'createdAt'>
  | Omit<UpdateLyricPatch, 'id' | 'createdAt'>
  | Omit<ReassignPartPatch, 'id' | 'createdAt'>
  | Omit<RenamePartPatch, 'id' | 'createdAt'>
  | Omit<SetTempoPatch, 'id' | 'createdAt'>

export type PatchApplyResult =
  | {
      ok: true
      xml: string
      score: NormalizedScore
      appliedCount: number
    }
  | {
      ok: false
      error: string
      failedPatchId: string
    }
