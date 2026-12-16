import { lyricLanguages } from '@notetool/shared'
import { singingLanguage } from '../audio/syllables'
import type { Room } from '../audio/room'
import type { SoundMode } from '../audio/audio-provider'

export interface SoundProps {
  finnish?: boolean
  room: Room
  onRoomChange: (room: Room) => void
  soundMode: SoundMode
  onSoundModeChange: (mode: SoundMode) => void
}

export function SoundPicker({
  finnish,
  room,
  onRoomChange,
  soundMode,
  onSoundModeChange
}: SoundProps) {
  const lang = singingLanguage(soundMode)
  return (
    <div className="flex flex-wrap gap-2">
      <select
        aria-label="Playback sound mode"
        value={lang ? 'sing-eng' : soundMode}
        onChange={(e) => onSoundModeChange(e.target.value as SoundMode)}
        className="min-h-[44px] rounded-xl border border-border bg-paper px-3 text-sm font-semibold text-ink"
      >
        <option value="sing-eng">{finnish ? 'Lauletut sanat' : 'Sing lyrics'}</option>
        <option value="classical">
          {finnish ? 'Kuoro · Klassinen' : 'Choir · Classical'}
        </option>
        <option value="pop">{finnish ? 'Kuoro · Pop' : 'Choir · Pop'}</option>
        <option value="choir">A cappella · Ah</option>
        <option value="ooh">A cappella · Ooh</option>
        <option value="focus-piano">{finnish ? 'Piano ja kuoro' : 'My piano + choir'}</option>
        <option value="piano">Piano</option>
        <option value="pure">{finnish ? 'Puhtaat sävelet' : 'Pure tones'}</option>
      </select>
      {lang && (
        <select
          aria-label="Singing language"
          value={lang}
          onChange={(e) => onSoundModeChange(('sing-' + e.target.value) as SoundMode)}
          className="min-h-[44px] rounded-xl border border-border bg-paper px-3 text-sm font-semibold text-ink"
        >
          {Object.entries(lyricLanguages).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      )}
      <select
        aria-label="Room acoustics"
        value={room}
        onChange={(e) => onRoomChange(e.target.value as Room)}
        className="min-h-[44px] rounded-xl border border-border bg-paper px-3 text-sm font-semibold text-ink"
      >
        <option value="dry">{finnish ? 'Ei kaikua' : 'No reverb'}</option>
        <option value="studio">{finnish ? 'Harjoitussali' : 'Rehearsal room'}</option>
        <option value="hall">{finnish ? 'Konserttisali' : 'Concert hall'}</option>
        <option value="church">{finnish ? 'Katedraali' : 'Cathedral'}</option>
      </select>
    </div>
  )
}
