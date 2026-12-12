import { useEffect, useState } from 'react'

const languages = {
  en: 'English',
  fi: 'Suomi',
  sv: 'Svenska',
  fr: 'Français',
  de: 'Deutsch',
  it: 'Italiano',
  es: 'Español'
}

export function Pronunciation({
  text,
  bar,
  playing
}: {
  text: string
  bar: number
  playing: boolean
}) {
  const [language, setLanguage] = useState('en')
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [speaking, setSpeaking] = useState(false)
  const [error, setError] = useState(false)
  const speech = window.speechSynthesis
  useEffect(() => {
    if (!speech) return
    const load = () => setVoices(speech.getVoices().filter((v) => v.localService))
    load()
    speech.addEventListener('voiceschanged', load)
    return () => speech.removeEventListener('voiceschanged', load)
  }, [speech])
  useEffect(() => {
    setError(false)
    setSpeaking(false)
    return () => speech?.cancel()
  }, [speech, bar, text, language, playing])
  if (!speech || !text.trim() || playing) return null
  const voice = voices.find((v) => v.lang.toLowerCase().split(/[-_]/)[0] === language)
  return (
    <div className="flex flex-wrap gap-2 justify-center items-center text-sm p-2 bg-white">
      <select
        aria-label="Pronunciation language"
        className="rounded-lg border border-border p-3"
        value={language}
        onChange={(e) => setLanguage(e.target.value)}
      >
        {Object.entries(languages).map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
      {voice ? (
        <button
          className="text-brand-700 font-semibold min-h-[44px]"
          onClick={() => {
            if (speaking) {
              speech.cancel()
              setSpeaking(false)
              return
            }
            const utterance = new SpeechSynthesisUtterance(text)
            utterance.voice = voice
            utterance.lang = voice.lang
            utterance.rate = 0.82
            utterance.onend = () => setSpeaking(false)
            utterance.onerror = (e) => {
              setSpeaking(false)
              setError(!['canceled', 'interrupted'].includes(e.error))
            }
            setSpeaking(true)
            setError(false)
            speech.speak(utterance)
          }}
        >
          {speaking ? 'Stop reading' : 'Speak words · bar ' + bar}
        </button>
      ) : (
        <span>Install a local voice for this language.</span>
      )}
      {error && <span role="alert">Could not play this voice.</span>}
    </div>
  )
}
