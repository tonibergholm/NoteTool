import type { SoundMode } from '../audio/audio-provider'

export interface SoundProps {
  soundMode: SoundMode
  onSoundModeChange: (mode: SoundMode) => void
}

export function SoundPicker({ soundMode, onSoundModeChange }: SoundProps) {
  return (
    <select
      aria-label="Playback sound mode"
      value={soundMode}
      onChange={(e) => onSoundModeChange(e.target.value as SoundMode)}
      className="min-h-[44px] rounded-xl border border-border bg-paper px-3 text-sm font-semibold text-ink"
    >
      <option value="choir">A cappella · Ah</option>
      <option value="ooh">A cappella · Ooh</option>
      <option value="focus-piano">My piano + choir</option>
      <option value="piano">Piano</option>
      <option value="pure">Pure tones</option>
    </select>
  )
}
