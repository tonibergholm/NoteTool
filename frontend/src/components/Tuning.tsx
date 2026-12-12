import { useEffect, useRef, useState } from 'react'
import { estimateMidi, pitchName } from '../audio/intonation'

export function Tuning({ target, fi }: { target: number; fi: boolean }) {
  const [active, setActive] = useState(false)
  const [pitch, setPitch] = useState<number | null>(null)
  const [error, setError] = useState(false)
  const current = useRef<null | (() => void)>(null)
  useEffect(() => {
    function stop() {
      current.current?.()
    }
    document.addEventListener('visibilitychange', stop)
    window.addEventListener('pagehide', stop)
    return () => {
      document.removeEventListener('visibilitychange', stop)
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [])
  async function listen() {
    if (current.current) {
      current.current()
      return
    }
    let ctx: AudioContext | undefined,
      stream: MediaStream | undefined,
      timer = 0
    const stop = () => {
      window.clearInterval(timer)
      stream?.getTracks().forEach((t) => t.stop())
      void ctx?.close().catch(() => {})
      current.current = null
      setActive(false)
      setPitch(null)
    }
    current.current = stop
    setActive(true)
    setError(false)
    try {
      ctx = new AudioContext()
      await ctx.resume()
      if (current.current !== stop) return
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (current.current !== stop) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 4096
      ctx.createMediaStreamSource(stream).connect(analyser)
      const frame = new Float32Array(analyser.fftSize)
      const recent: number[] = []
      const end = Date.now() + 30000
      timer = window.setInterval(() => {
        if (Date.now() > end) {
          stop()
          return
        }
        analyser.getFloatTimeDomainData(frame)
        const note = estimateMidi(frame, analyser.context.sampleRate)
        if (note === null) {
          setPitch(null)
          recent.length = 0
          return
        }
        recent.push(note)
        if (recent.length > 5) recent.shift()
        setPitch([...recent].sort((a, b) => a - b)[Math.floor(recent.length / 2)])
      }, 90)
    } catch {
      if (current.current === stop) {
        stop()
        setError(true)
      }
    }
  }
  const cents = pitch === null ? 0 : Math.round((pitch - target) * 100)
  return (
    <details
      onToggle={(e) => {
        if (!e.currentTarget.open) current.current?.()
      }}
      className="text-sm mb-5 rounded-xl border border-border bg-white px-4"
    >
      <summary className="font-semibold text-brand-700 py-3 cursor-pointer">
        {fi ? 'Tarkista lähtöääni' : 'Check my tuning'} · {pitchName(target, fi)}
      </summary>
      <p>
        {fi
          ? 'Kuuntele lähtöääni ja laula se yksin. Mikrofoni toimii vain tällä laitteella 30 sekuntia. Ääntä ei tallenneta.'
          : 'Hear your pitch, then sing it alone. The microphone listens on this device for 30 seconds. Audio is never saved or sent.'}
      </p>
      <div className="flex items-center flex-wrap gap-3 py-3">
        <button
          className="bg-brand-600 px-4 rounded-xl text-white font-semibold"
          onClick={() => void listen()}
        >
          {active
            ? fi
              ? 'Lopeta'
              : 'Stop listening'
            : fi
              ? 'Käytä mikrofonia'
              : 'Use microphone'}
        </button>
        {active && (
          <output aria-live="off">
            {pitch === null
              ? fi
                ? 'Laula yksi ääni…'
                : 'Sing a steady note…'
              : pitchName(pitch, fi) +
                ' · ' +
                (cents > 0 ? '+' : '') +
                cents +
                (fi ? ' senttiä' : ' cents') +
                ' · ' +
                (Math.abs(cents) <= 12
                  ? fi
                    ? 'Vireessä'
                    : 'In tune'
                  : cents > 0
                    ? fi
                      ? 'Liian korkea'
                      : 'Sharp'
                    : fi
                      ? 'Liian matala'
                      : 'Flat')}
          </output>
        )}
        {error && (
          <span role="alert">
            {fi
              ? 'Tarkista mikrofonin käyttöoikeus selaimessa.'
              : 'Check microphone permission in your browser and open the secure site.'}
          </span>
        )}
      </div>
    </details>
  )
}
