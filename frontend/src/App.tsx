import type { Room } from './audio/room'
import { barLabel, sections } from './bar-labels'
import type { PreviousLoops } from './components/LoopReview'
import { localFetch, appPath, hosted, base } from './paths'
import { practiceMix } from './audio/practice-mix'
import { Songs, api, singer, type SongList } from './components/Songs'
import { portable } from './edition'
import { Prepare, Rehearsal } from './components/Rehearsal'
import { Lyrics } from './components/Lyrics'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { reviewBars } from '@notetool/shared'
import type {
  NewEditPatch,
  NormalizedNote,
  SampleSummary,
  ScoreJobRecord,
  ScoreResultPayload
} from '@notetool/shared'
import {
  fetchHealth,
  fetchJobResult,
  fetchSamples,
  fetchSavedJobs,
  openSampleSession,
  submitPatch,
  undoLastPatch
} from './api/client'
import type { PartMixSettings, PlaybackSnapshot, SoundMode } from './audio/audio-provider'
import { ChoirAudioEngine } from './audio/choir-audio-engine'
import { DiagnosticsDrawer } from './components/DiagnosticsDrawer'
import { EditInspector } from './components/EditInspector'
import { ScoreCanvas } from './components/ScoreCanvas'
import { downloaded, downloads } from './offline'
import { PracticeBar } from './components/PracticeBar'
import {
  entrance,
  lastPiece,
  preferredSection,
  rememberSection,
  readPractice,
  savePractice,
  type Passage
} from './practice'
import { TopBar } from './components/TopBar'
import { TransportBar } from './components/TransportBar'
import { VoiceMixer, type MixPreset } from './components/VoiceMixer'
import { UploadModal } from './components/UploadModal'

function pickDefaultMyPartId(payload: ScoreResultPayload): string | null {
  const parts = payload.score.parts
  if (parts.length === 0) return null
  const alto2 = parts.find(
    (p) => p.abbreviation?.toUpperCase() === 'A2' || p.name.toLowerCase().includes('alto 2')
  )
  return alto2 ? alto2.id : parts[0].id
}

function buildPresetMix(
  payload: ScoreResultPayload,
  myPartId: string | null,
  preset: MixPreset,
  prevMix: Record<string, PartMixSettings>
): Record<string, PartMixSettings> {
  const next: Record<string, PartMixSettings> = {}
  const parts = payload.score.parts
  for (let i = 0; i < parts.length; i += 1) {
    const p = parts[i]
    const prevOctave = prevMix[p.id]?.octaveShift ?? 0
    const isMy = p.id === myPartId

    if (preset === 'my-loud') {
      next[p.id] = {
        gain: isMy ? 1.15 : 0.28,
        muted: false,
        solo: false,
        octaveShift: prevOctave
      }
    } else if (preset === 'my-solo') {
      next[p.id] = {
        gain: isMy ? 1.05 : 0.7,
        muted: !isMy,
        solo: false,
        octaveShift: prevOctave
      }
    } else if (preset === 'my-muted') {
      next[p.id] = {
        gain: isMy ? 0.8 : 0.85,
        muted: isMy,
        solo: false,
        octaveShift: prevOctave
      }
    } else {
      next[p.id] = {
        gain: 0.75,
        muted: false,
        solo: false,
        octaveShift: prevOctave
      }
    }
  }
  return next
}

export default function App() {
  const engineRef = useRef<ChoirAudioEngine | null>(null)
  if (!engineRef.current) {
    engineRef.current = new ChoirAudioEngine()
  }
  const engine = engineRef.current

  const [payload, setPayload] = useState<ScoreResultPayload | null>(null)
  const [baseLocalXml, setBaseLocalXml] = useState<string | null>(null)
  const [samples, setSamples] = useState<SampleSummary[]>([])
  const [savedJobs, setSavedJobs] = useState<ScoreJobRecord[]>([])
  const [activeSampleId, setActiveSampleId] = useState<string | null>(null)
  const [omrStatus, setOmrStatus] = useState<{
    available: boolean
    reason?: string
  }>({ available: false })

  const [myPartId, setMyPartId] = useState<string | null>(null)
  const [partMix, setPartMix] = useState<Record<string, PartMixSettings>>({})
  const [tempoScale, setTempoScale] = useState(1)
  const [startMeasure, setStartMeasure] = useState(1)
  const [endMeasure, setEndMeasure] = useState(1)
  const [loopEnabled, setLoopEnabled] = useState(false)
  const [metronomeEnabled, setMetronomeEnabled] = useState(false)
  const [countInEnabled, setCountInEnabled] = useState(true)
  const [room, setRoom] = useState<Room>('dry')
  const [verse, setVerse] = useState<string | undefined>()
  const [soundMode, setSoundMode] = useState<SoundMode>('classical')
  const [zoom, setZoom] = useState(0.9)

  const [snapshot, setSnapshot] = useState<PlaybackSnapshot>(() => engine.getSnapshot())

  const [editMode, setEditMode] = useState(false)
  const [selectedNote, setSelectedNote] = useState<NormalizedNote | null>(null)
  const [isPatching, setIsPatching] = useState(false)
  const [patchError, setPatchError] = useState<string | null>(null)

  const [tabletOrigin, setTabletOrigin] = useState(location.origin + base.slice(0, -1))
  useEffect(() => {
    if (!singer)
      void api<{ origin: string }>('/api/tablet')
        .then((r) => {
          if (r.origin) setTabletOrigin(r.origin)
        })
        .catch(() => {})
  }, [])
  const [songsOpen, setSongsOpen] = useState(
    (hosted && !new URLSearchParams(location.search).has('edition')) ||
      new URLSearchParams(location.search).has('library') ||
      new URLSearchParams(location.search).has('songs')
  )
  const [plan, setPlan] = useState<SongList['plan']>({
    date: '',
    order: [],
    message: '',
    version: 0
  })
  const [uploadOpen, setUploadOpen] = useState(false)
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false)
  const [mobileMixerOpen, setMobileMixerOpen] = useState(false)
  const [startupError, setStartupError] = useState<string | null>(null)

  const [offline, setOffline] = useState(false)
  const [resumeReady, setResumeReady] = useState(false)
  const [confirmSection, setConfirmSection] = useState('')
  const [home, setHome] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [lyrics, setLyrics] = useState(false)
  const [tools, setTools] = useState(false)
  const [focus, setFocus] = useState(false)
  const [pick, setPick] = useState<number | null>(null)
  const [ramp, setRamp] = useState(false)
  useEffect(() => {
    engine.onFasterLoop = ramp ? setTempoScale : undefined
  }, [engine, ramp])
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [previousLoops, setPreviousLoops] = useState<PreviousLoops | null>(null)
  const [passages, setPassages] = useState<Passage[]>([])
  const [storageFailed, setStorageFailed] = useState(false)
  const pieceKey = activeSampleId ? 'sample:' + activeSampleId : payload?.job.jobId

  useEffect(() => {
    if (!pieceKey || !myPartId) return
    if (pieceKey.startsWith('local-')) {
      setStorageFailed(true)
      return
    }
    const saved = savePractice(pieceKey, {
      myPartId,
      partMix,
      startMeasure,
      endMeasure,
      zoom,
      focus,
      notes,
      passages,
      loopEnabled,
      countInEnabled,
      metronomeEnabled,
      tempoScale,
      room,
      verse,
      soundMode,
      bar: snapshot.currentMeasure
    })
    setStorageFailed(!saved)
  }, [
    pieceKey,
    myPartId,
    partMix,
    startMeasure,
    endMeasure,
    zoom,
    focus,
    notes,
    passages,
    loopEnabled,
    countInEnabled,
    metronomeEnabled,
    tempoScale,
    room,
    verse,
    soundMode,
    snapshot.currentMeasure
  ])

  const applyNewScorePayload = useCallback(
    (nextPayload: ScoreResultPayload, sampleId?: string, readOnly = false) => {
      const edition = nextPayload.job.edition
      setPreviousLoops(null)
      setHome(!!edition)
      setLyrics(false)
      setPreparing(false)
      setOffline(readOnly)
      setPayload(nextPayload)
      setActiveSampleId(sampleId ?? null)
      setBaseLocalXml(nextPayload.job.jobId.startsWith('local-') ? nextPayload.musicXml : null)
      setSelectedNote(null)
      setPatchError(null)

      const key = sampleId ? 'sample:' + sampleId : nextPayload.job.jobId
      const saved = readPractice(key, nextPayload.score)
      const preference = edition ? preferredSection(nextPayload.score) : null
      setConfirmSection(!saved && preference && !preference.id ? preference.previous : '')
      setResumeReady(!!saved)
      const myPartId =
        saved?.myPartId ??
        preference?.id ??
        edition?.partId ??
        pickDefaultMyPartId(nextPayload)
      const config = {
        myPartId,
        partMix: saved?.partMix ?? buildPresetMix(nextPayload, myPartId, 'my-loud', {}),
        startMeasure: saved?.startMeasure ?? 1,
        endMeasure: saved?.endMeasure ?? Math.max(1, nextPayload.score.measures.length),
        tempoScale: saved?.tempoScale ?? edition?.passages[0]?.speed ?? 1,
        loopEnabled: saved?.loopEnabled ?? false,
        countInEnabled: saved?.countInEnabled ?? true,
        metronomeEnabled: saved?.metronomeEnabled ?? false,
        room: saved?.room ?? (nextPayload.score.guide ? ('hall' as const) : ('dry' as const)),
        verse: saved?.verse,
        soundMode:
          saved?.soundMode ??
          (nextPayload.score.guide ? ('sing-eng' as const) : ('classical' as const))
      }
      setMyPartId(myPartId)
      setPartMix(config.partMix)
      setStartMeasure(config.startMeasure)
      setEndMeasure(config.endMeasure)
      setTempoScale(config.tempoScale)
      setLoopEnabled(config.loopEnabled)
      setCountInEnabled(config.countInEnabled)
      setMetronomeEnabled(config.metronomeEnabled)
      setRoom(config.room)
      setVerse(config.verse)
      setSoundMode(config.soundMode)
      setZoom(saved?.zoom ?? 0.9)
      setFocus(saved?.focus ?? Boolean(edition))
      setPick(null)
      setRamp(false)
      setNotes(saved?.notes ?? {})
      setPassages(saved?.passages ?? edition?.passages ?? [])
      setRedo([])
      setEditMode(false)
      setTools(false)
      engine.stop()
      engine.updateConfig(config)
      engine.loadScore(nextPayload.score)
      if (saved && saved.bar > config.startMeasure) {
        engine.seekQuarter(nextPayload.score.measures[saved.bar - 1].startQuarter)
      }
    },
    [engine]
  )

  // Subscribe to audio snapshot updates and dispose engine on unmount
  useEffect(() => {
    const interrupt = () => {
      if (document.hidden && engine.getSnapshot().status === 'playing') engine.pause()
    }
    document.addEventListener('visibilitychange', interrupt)
    const unsub = engine.subscribe((snap) => setSnapshot(snap))
    return () => {
      document.removeEventListener('visibilitychange', interrupt)
      unsub()
      engine.dispose()
    }
  }, [engine])

  const refreshSavedJobs = useCallback(async () => {
    try {
      if (portable.length) return portable.map((p) => p.job)
      const list = await api<SongList>('/api/songs')
      setPlan(list.plan)
      const jobs = singer ? list.jobs : await fetchSavedJobs()
      const ordered = new Map(list.plan.order.map((id, i) => [id, i]))
      jobs.sort(
        (a, b) => (ordered.get(a.jobId) ?? Infinity) - (ordered.get(b.jobId) ?? Infinity)
      )
      setSavedJobs(jobs)
      return jobs
    } catch {
      return []
    }
  }, [])

  // Check for new editions on reconnection without interrupting the current bar.
  useEffect(() => {
    if (portable.length) return
    const reconnect = () => {
      void refreshSavedJobs()
    }
    window.addEventListener('online', reconnect)
    return () => window.removeEventListener('online', reconnect)
  }, [refreshSavedJobs])

  // Initial load: health check, samples list, and latest saved score (or default sample)
  useEffect(() => {
    let cancelled = false

    if (portable.length) {
      setSavedJobs(portable.map((p) => p.job))
      applyNewScorePayload(portable.find((p) => p.job.jobId === lastPiece()) ?? portable[0])
      return
    }

    const requested = new URLSearchParams(location.search).get('edition')
    if (singer) {
      void (async () => {
        try {
          const jobs = await refreshSavedJobs()
          if (cancelled) return
          const chosen =
            requested ||
            jobs.find((j) => j.jobId === lastPiece())?.jobId ||
            jobs[0]?.jobId ||
            'latest'
          const response = await localFetch('/api/rehearsal/' + encodeURIComponent(chosen))
          if (response.ok) {
            const result: ScoreResultPayload = await response.json()
            if (!cancelled) {
              applyNewScorePayload(result)
              const q = new URLSearchParams(location.search)
              const a = Number(q.get('from')),
                b = Number(q.get('through')),
                speed = Number(q.get('speed'))
              if (
                Number.isInteger(a) &&
                Number.isInteger(b) &&
                a >= 1 &&
                a <= b &&
                b <= result.score.measures.length &&
                speed >= 0.5 &&
                speed <= 2
              ) {
                engine.stop()
                engine.updateConfig({
                  startMeasure: a,
                  endMeasure: b,
                  loopEnabled: true,
                  tempoScale: speed
                })
                setStartMeasure(a)
                setEndMeasure(b)
                setTempoScale(speed)
                setLoopEnabled(true)
              }
            }
            return
          }
        } catch {
          try {
            const copies = await downloads()
            const id =
              requested && requested !== 'latest'
                ? requested
                : (copies.find((c) => c.jobId === lastPiece())?.jobId ?? copies[0]?.jobId)
            const result = id ? await downloaded(id) : null
            if (result?.job.edition) {
              if (!cancelled) applyNewScorePayload(result, undefined, true)
              return
            }
          } catch {
            /* No local edition available. */
          }
        }
        if (!cancelled) setSongsOpen(true)
        if (!cancelled)
          setStartupError('Rehearsal edition unavailable. Check your connection and the link.')
      })()
      return () => {
        cancelled = true
      }
    }
    fetchHealth()
      .then((h) => {
        if (!cancelled) {
          setOmrStatus({ available: h.omr.available, reason: h.omr.reason })
        }
      })
      .catch(() => undefined)

    fetchSamples()
      .then((list) => {
        if (!cancelled) setSamples(list)
      })
      .catch(() => undefined)

    const loadInitialScore = async () => {
      try {
        const jobs = await refreshSavedJobs()
        if (cancelled) return
        const last = lastPiece()
        if (last?.startsWith('sample:')) {
          const id = last.slice(7)
          const sample = await openSampleSession(id)
          if (!cancelled) applyNewScorePayload(sample, id)
          return
        }
        const latestDone =
          jobs.find((j) => !j.archived && j.status === 'done' && j.jobId === last) ??
          jobs.find((j) => j.edition && !j.archived) ??
          jobs.find((j) => !j.archived && j.status === 'done')
        if (latestDone) {
          const result = await fetchJobResult(latestDone.jobId)
          if (!cancelled) {
            applyNewScorePayload(result)
            return
          }
        }
      } catch {
        // A saved copy can still be opened when the server is unreachable.
      }

      try {
        const copies = await downloads()
        const copy = copies.find((item) => item.jobId === lastPiece()) ?? copies[0]
        if (copy) {
          const result = await downloaded(copy.jobId)
          if (cancelled) return
          if (result) {
            applyNewScorePayload(result, undefined, true)
            return
          }
        }
      } catch {
        // Browser storage may be unavailable.
      }
      if (cancelled) return
      try {
        const sampleRes = await openSampleSession('jingle-bells-excerpt')
        if (!cancelled) {
          applyNewScorePayload(sampleRes, 'jingle-bells-excerpt')
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setStartupError(
            err instanceof Error
              ? err.message
              : 'Could not reach backend API. Open a MusicXML/.mxl file directly.'
          )
        }
      }
    }

    void loadInitialScore()

    return () => {
      cancelled = true
    }
  }, [applyNewScorePayload, refreshSavedJobs])

  const handleSelectSample = async (sampleId: string) => {
    setStartupError(null)
    const res = await openSampleSession(sampleId)
    applyNewScorePayload(res, sampleId)
  }

  const handleOpenSavedJob = async (jobId: string) => {
    setStartupError(null)
    const res =
      portable.find((p) => p.job.jobId === jobId) ??
      (singer
        ? await api<ScoreResultPayload>('/api/rehearsal/' + jobId)
        : await fetchJobResult(jobId))
    if (singer && !portable.length)
      history.replaceState(null, '', appPath('/?edition=') + encodeURIComponent(jobId))
    applyNewScorePayload(res)
    const previous = payload?.job.edition
    const next = res.job.edition
    const series = previous?.seriesId ?? previous?.sourceId
    if (
      payload &&
      previous &&
      next &&
      series &&
      series === (next.seriesId ?? next.sourceId) &&
      res.job.createdAt > payload.job.createdAt
    ) {
      const loops = passages.filter(
        (item) =>
          !previous.passages.some(
            (other) =>
              other.name === item.name &&
              other.start === item.start &&
              other.end === item.end &&
              other.speed === item.speed
          )
      )
      if (
        loopEnabled &&
        !passages.some((item) => item.start === startMeasure && item.end === endMeasure)
      ) {
        loops.unshift({
          name: 'Last loop',
          start: startMeasure,
          end: endMeasure,
          speed: tempoScale
        })
      }
      if (loops.length)
        setPreviousLoops({ title: previous.title, measures: payload.score.measures, loops })
    }
  }

  const handlePlayPause = () => {
    if (!payload) return
    engine.unlock()
    if (snapshot.status === 'playing') {
      engine.pause()
    } else {
      void engine.play(payload.score)
    }
  }

  const handleStop = () => {
    engine.stop()
  }

  const handleSelectMyPart = (partId: string) => {
    if (!payload) return
    const section = payload.score.parts.find((p) => p.id === partId)
    if (section && payload.job.edition) rememberSection(section.name)
    setConfirmSection('')
    setMyPartId(partId)
    const nextMix = buildPresetMix(payload, partId, 'my-loud', partMix)
    setPartMix(nextMix)
    engine.updateConfig({ myPartId: partId, partMix: nextMix })
  }

  const handleApplyPreset = (preset: MixPreset) => {
    if (!payload) return
    const nextMix = buildPresetMix(payload, myPartId, preset, partMix)
    setPartMix(nextMix)
    engine.updateConfig({ partMix: nextMix })
  }

  const handleUpdatePartMix = (partId: string, partial: Partial<PartMixSettings>) => {
    const existing = partMix[partId] ?? {
      gain: 0.75,
      muted: false,
      solo: false,
      octaveShift: 0
    }
    const nextMix: Record<string, PartMixSettings> = {
      ...partMix,
      [partId]: { ...existing, ...partial }
    }
    setPartMix(nextMix)
    engine.updateConfig({ partMix: nextMix })
  }

  const [redo, setRedo] = useState<NewEditPatch[]>([])
  const handleApplyPatch = async (patchInput: NewEditPatch, replaying = false) => {
    if (!payload) return
    setIsPatching(true)
    setPatchError(null)
    try {
      const updated = await submitPatch(payload, baseLocalXml, patchInput)
      setRedo(replaying ? redo.slice(1) : [])
      setPayload(updated)
      engine.loadScore(updated.score)
      if (selectedNote) {
        let refreshed: NormalizedNote | null = null
        for (let i = 0; i < updated.score.parts.length; i += 1) {
          const found = updated.score.parts[i].notes.find((n) => n.id === selectedNote.id)
          if (found) {
            refreshed = found
            break
          }
        }
        setSelectedNote(refreshed)
      }
    } catch (err) {
      setPatchError(err instanceof Error ? err.message : 'Patch rejected.')
    } finally {
      setIsPatching(false)
    }
  }

  const handleUndoLast = async () => {
    if (!payload) return
    setIsPatching(true)
    setPatchError(null)
    try {
      const updated = await undoLastPatch(payload, baseLocalXml)
      if (payload.patches.length)
        setRedo([payload.patches[payload.patches.length - 1], ...redo])
      setPayload(updated)
      engine.loadScore(updated.score)
      if (selectedNote) {
        let refreshed: NormalizedNote | null = null
        for (let i = 0; i < updated.score.parts.length; i += 1) {
          const found = updated.score.parts[i].notes.find((n) => n.id === selectedNote.id)
          if (found) {
            refreshed = found
            break
          }
        }
        setSelectedNote(refreshed)
      }
    } catch (err) {
      setPatchError(err instanceof Error ? err.message : 'Undo failed.')
    } finally {
      setIsPatching(false)
    }
  }

  const handleExportMusicXml = () => {
    if (!payload) return
    if (!offline && !payload.job.jobId.startsWith('local-')) {
      window.open(
        appPath(`/api/jobs/${encodeURIComponent(payload.job.jobId)}/musicxml`),
        '_blank'
      )
      return
    }
    const blob = new Blob([payload.musicXml], {
      type: 'application/vnd.recordare.musicxml+xml;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${payload.job.fileName.replace(/\.[^.]+$/, '')}-edited.musicxml`
    a.click()
    URL.revokeObjectURL(url)
  }

  const reviews = useMemo(() => (payload ? reviewBars(payload.score) : []), [payload])

  const playFromBar = (bar: number) => {
    if (!payload) return
    engine.unlock()
    engine.stop()
    if (bar < startMeasure || bar > endMeasure) {
      const last = payload.score.measures.length
      setStartMeasure(1)
      setEndMeasure(last)
      setLoopEnabled(false)
      engine.updateConfig({ startMeasure: 1, endMeasure: last, loopEnabled: false })
    }
    engine.seekQuarter(payload.score.measures[bar - 1].startQuarter)
    setDiagnosticsOpen(false)
    void engine.play(payload.score)
  }

  const myPartObj = payload?.score.parts.find((p) => p.id === myPartId) ?? null
  const myPartLabel = myPartObj ? myPartObj.abbreviation || myPartObj.name : null

  const changeRoom = (next: Room) => {
    setRoom(next)
    engine.updateConfig({ room: next })
  }
  const changeSound = (mode: SoundMode) => {
    setSoundMode(mode)
    engine.updateConfig({ soundMode: mode })
  }
  const pitch = useMemo(
    () => payload && entrance(payload.score, myPartId, snapshot.currentMeasure, endMeasure),
    [payload, myPartId, snapshot.currentMeasure, endMeasure]
  )
  const measure = payload?.score.measures[snapshot.currentMeasure - 1]
  const edition = payload?.job.edition
  const changeRange = (bar: number, end: number, repeat: boolean, speed: number) => {
    if (!payload) return
    engine.stop()
    const start = repeat ? bar : 1
    setStartMeasure(start)
    setEndMeasure(end)
    setLoopEnabled(repeat)
    setTempoScale(speed)
    engine.updateConfig({
      startMeasure: start,
      endMeasure: end,
      loopEnabled: repeat,
      tempoScale: speed
    })
    if (!repeat) engine.seekQuarter(payload.score.measures[bar - 1].startQuarter)
  }
  const target =
    pitch?.soundingMidi === undefined
      ? undefined
      : pitch.soundingMidi + 12 * (partMix[pitch.partId]?.octaveShift ?? 0)
  const cue = () => {
    if (target === undefined) return
    if (snapshot.status === 'playing') engine.pause()
    engine.previewPitch(target)
  }
  const practice = payload && !tools
  const showSongs = () => {
    engine.pause()
    void refreshSavedJobs()
    setSongsOpen(true)
  }
  const openLibrary = () => {
    void refreshSavedJobs()
    setUploadOpen(true)
  }

  return (
    <div className="app-shell flex flex-col bg-paper text-ink">
      <div
        className="contents"
        aria-hidden={home || songsOpen || uploadOpen}
        inert={home || songsOpen || uploadOpen}
      >
        {storageFailed && (
          <p role="alert" className="bg-amber-100 p-2 text-sm">
            {pieceKey?.startsWith('local-')
              ? 'Temporary score. Export your edits before closing.'
              : 'This browser could not save your practice settings.'}
          </p>
        )}
        {practice && payload ? (
          <PracticeBar
            room={room}
            onRoomChange={changeRoom}
            soundMode={soundMode}
            onSoundModeChange={changeSound}
            title={
              (offline ? 'Offline · ' : '') +
              (edition?.title || payload.score.title || payload.job.fileName)
            }
            part={myPartObj?.name ?? 'Voices'}
            focus={focus}
            snapshot={snapshot}
            start={startMeasure}
            end={endMeasure}
            total={payload.score.measures.length}
            pick={() => {
              engine.pause()
              setLyrics(false)
              setPick(0)
            }}
            share={
              edition && !portable.length && !offline
                ? (from, through) =>
                    tabletOrigin +
                    '/?edition=' +
                    payload.job.jobId +
                    '&from=' +
                    from +
                    '&through=' +
                    through +
                    '&speed=' +
                    tempoScale
                : undefined
            }
            mix={() => {
              const blob = practiceMix(payload.score, {
                partMix,
                tempoScale,
                startMeasure,
                endMeasure,
                metronomeEnabled,
                countInEnabled,
                loopEnabled: false,
                myPartId,
                room,
                verse,
                soundMode
              })
              const a = document.createElement('a')
              a.download =
                (payload.score.title || 'Choir') +
                ' ' +
                myPartLabel +
                ' ' +
                startMeasure +
                '-' +
                endMeasure +
                '.wav'
              a.href = URL.createObjectURL(blob)
              a.click()
              window.setTimeout(() => URL.revokeObjectURL(a.href), 30000)
            }}
            zoom={zoom}
            setZoom={setZoom}
            count={countInEnabled}
            metronome={metronomeEnabled}
            toggle={(key, value) => {
              if (key === 'countInEnabled') setCountInEnabled(value)
              else setMetronomeEnabled(value)
              engine.updateConfig({ [key]: value })
            }}
            ramp={ramp}
            setRamp={setRamp}
            report={
              edition && !portable.length && !offline
                ? async (text) => {
                    await api('/api/correction', 'POST', {
                      jobId: payload.job.jobId,
                      partId: myPartId,
                      bar: snapshot.currentMeasure,
                      text
                    })
                  }
                : undefined
            }
            labels={payload.score.measures.map(barLabel)}
            sections={sections(payload.score.measures)}
            meter={measure ? `${measure.beats}/${measure.beatType}` : ''}
            speed={tempoScale}
            loop={loopEnabled}
            reviewCount={reviews.length}
            pitchBar={pitch?.measureNumber}
            passages={passages}
            onSongs={showSongs}
            onLibrary={
              edition
                ? () => {
                    engine.pause()
                    setHome(true)
                  }
                : showSongs
            }
            onReview={() => setDiagnosticsOpen(true)}
            onMixer={() => setMobileMixerOpen(true)}
            onTools={
              offline || edition
                ? undefined
                : () => {
                    setLyrics(false)
                    setTools(true)
                  }
            }
            onFocus={() => setFocus(!focus)}
            onPitch={cue}
            onPlay={handlePlayPause}
            onStop={handleStop}
            onSeek={(n) => engine.seekQuarter(payload.score.measures[n - 1].startQuarter)}
            onSpeed={(tempoScale) => {
              setTempoScale(tempoScale)
              engine.updateConfig({ tempoScale })
            }}
            onRange={changeRange}
            lyrics={lyrics}
            onLyrics={
              myPartObj?.notes.some((n) => n.lyric) ? () => setLyrics(!lyrics) : undefined
            }
            note={notes[myPartId + ':' + snapshot.currentMeasure] || ''}
            onNote={(value) =>
              setNotes((prev) => ({
                ...prev,
                [myPartId + ':' + snapshot.currentMeasure]: value
              }))
            }
            onSave={setPassages}
          />
        ) : (
          <div className="max-h-[55vh] overflow-auto shrink-0">
            {payload && (
              <button
                className="min-h-[44px] bg-brand-600 text-white font-semibold w-full"
                onClick={() => {
                  setEditMode(false)
                  setSelectedNote(null)
                  setTools(false)
                }}
              >
                Back to practice
              </button>
            )}
            {payload?.revision && !edition && (
              <button
                className="w-full min-h-[44px] bg-brand-50 text-brand-700 font-semibold"
                onClick={() => {
                  engine.pause()
                  setPreparing(true)
                }}
              >
                Prepare rehearsal edition
              </button>
            )}
            {!singer && (
              <TopBar
                reviewCount={reviews.length}
                payload={payload}
                samples={samples}
                savedJobs={savedJobs.filter((j) => !j.archived)}
                activeSampleId={activeSampleId}
                editMode={editMode}
                omrAvailable={omrStatus.available}
                onSelectSample={(id) => void handleSelectSample(id)}
                onOpenSavedJob={(id) => void handleOpenSavedJob(id)}
                onOpenUpload={openLibrary}
                onToggleEditMode={() => {
                  setEditMode((prev) => {
                    if (prev) setSelectedNote(null)
                    return !prev
                  })
                  setPatchError(null)
                }}
                onToggleDiagnostics={() => setDiagnosticsOpen(true)}
                onExportMusicXml={handleExportMusicXml}
              />
            )}

            <TransportBar
              score={payload?.score ?? null}
              snapshot={snapshot}
              tempoScale={tempoScale}
              startMeasure={startMeasure}
              endMeasure={endMeasure}
              loopEnabled={loopEnabled}
              metronomeEnabled={metronomeEnabled}
              countInEnabled={countInEnabled}
              room={room}
              onRoomChange={changeRoom}
              soundMode={soundMode}
              zoom={zoom}
              myPartLabel={myPartLabel}
              onPlayPause={handlePlayPause}
              onStop={handleStop}
              onTempoScaleChange={(next) => {
                setTempoScale(next)
                engine.updateConfig({ tempoScale: next })
              }}
              onSetBaseTempo={async (bpm) => {
                await handleApplyPatch({
                  type: 'set_tempo',
                  tempoBpm: bpm
                })
                setTempoScale(1)
                engine.updateConfig({ tempoScale: 1 })
              }}
              onLoopRangeChange={(s, e) => {
                setStartMeasure(s)
                setEndMeasure(e)
                engine.updateConfig({ startMeasure: s, endMeasure: e })
              }}
              onToggleLoop={() => {
                const next = !loopEnabled
                setLoopEnabled(next)
                engine.updateConfig({ loopEnabled: next })
              }}
              onToggleMetronome={() => {
                const next = !metronomeEnabled
                setMetronomeEnabled(next)
                engine.updateConfig({ metronomeEnabled: next })
              }}
              onToggleCountIn={() => {
                const next = !countInEnabled
                setCountInEnabled(next)
                engine.updateConfig({ countInEnabled: next })
              }}
              onSoundModeChange={changeSound}
              onZoomChange={setZoom}
              onOpenMobileMixer={() => setMobileMixerOpen(true)}
            />
          </div>
        )}

        {startupError && !payload && (
          <div className="max-w-3xl mx-auto mt-6 px-4">
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-900">
              {startupError}
            </div>
          </div>
        )}

        {pick !== null && (
          <div className="bg-brand-700 text-white text-center text-sm py-2">
            {pick
              ? 'First bar ' + pick + ' · Tap the last bar'
              : 'Tap the first bar of the loop'}
            <button className="px-4 underline" onClick={() => setPick(null)}>
              Cancel
            </button>
          </div>
        )}
        <main className="flex-1 flex min-h-0 overflow-hidden">
          {payload && (
            <VoiceMixer
              room={room}
              onRoomChange={changeRoom}
              soundMode={soundMode}
              onSoundModeChange={changeSound}
              drawerOnly={Boolean(practice)}
              parts={payload.score.parts}
              myPartId={myPartId}
              partMix={partMix}
              smplrStatus={snapshot.smplrStatus}
              isMobileOpen={mobileMixerOpen}
              onCloseMobile={() => setMobileMixerOpen(false)}
              onSelectMyPart={handleSelectMyPart}
              onApplyPreset={handleApplyPreset}
              onUpdatePartMix={handleUpdatePartMix}
              onRenamePart={
                practice || offline
                  ? undefined
                  : async (partId, name) => {
                      const abbr = name.length <= 4 ? name : undefined
                      await handleApplyPatch({
                        type: 'rename_part',
                        partId,
                        name,
                        abbreviation: abbr
                      })
                    }
              }
            />
          )}

          {lyrics && payload && myPartObj ? (
            <Lyrics
              selected={verse ?? ''}
              onVerse={(id) => {
                setVerse(id)
                engine.updateConfig({ verse: id })
              }}
              soundMode={soundMode}
              onSoundModeChange={changeSound}
              part={myPartObj}
              score={payload.score}
              engine={engine}
              snapshot={snapshot}
              onSeek={(n) => engine.seekQuarter(payload.score.measures[n - 1].startQuarter)}
              start={startMeasure}
              end={endMeasure}
            />
          ) : (
            <ScoreCanvas
              pickBar={
                pick === null
                  ? undefined
                  : (n) => {
                      if (pick === 0) setPick(n)
                      else {
                        changeRange(Math.min(pick, n), Math.max(pick, n), true, tempoScale)
                        setPick(null)
                      }
                    }
              }
              focusId={practice && focus ? myPartId : null}
              musicXml={payload?.musicXml ?? null}
              score={payload?.score ?? null}
              zoom={zoom}
              editMode={editMode}
              selectedNoteId={selectedNote?.id ?? null}
              myPartId={myPartId}
              partMix={partMix}
              audioEngine={engine}
              onSelectNote={(n) => {
                setSelectedNote(n)
                setPatchError(null)
              }}
            />
          )}

          {editMode && selectedNote && payload && (
            <EditInspector
              note={selectedNote}
              parts={payload.score.parts}
              patchCount={payload.patches.length}
              isSaving={isPatching}
              error={patchError}
              onApplyPatch={handleApplyPatch}
              onUndoLast={handleUndoLast}
              onClose={() => setSelectedNote(null)}
            />
          )}
        </main>
      </div>

      <div
        className="contents"
        aria-hidden={songsOpen || uploadOpen}
        inert={songsOpen || uploadOpen}
      >
        {home && edition && payload && myPartId && (
          <Rehearsal
            guideActive={
              soundMode === 'sing-eng' &&
              !verse &&
              !partMix[myPartId]?.octaveShift &&
              tempoScale === payload.score.guide?.tempoScale
            }
            onGuide={() => {
              const guide = payload.score.guide
              if (!guide) return
              setVerse(undefined)
              setTempoScale(guide.tempoScale)
              setSoundMode('sing-eng')
              setRamp(false)
              const updated = { ...partMix }
              for (const [id, mix] of Object.entries(updated))
                updated[id] = { ...mix, octaveShift: 0 }
              setPartMix(updated)
              engine.updateConfig({
                tempoScale: guide.tempoScale,
                verse: undefined,
                soundMode: 'sing-eng',
                partMix: updated
              })
            }}
            target={songsOpen || uploadOpen ? undefined : target}
            room={room}
            onRoomChange={changeRoom}
            soundMode={soundMode}
            onSoundModeChange={changeSound}
            key={payload.job.jobId}
            plan={plan}
            piece={payload}
            partId={myPartId}
            speed={tempoScale}
            bar={snapshot.currentMeasure}
            offline={offline}
            editions={savedJobs.filter((j) => j.edition && !j.archived)}
            previousLoops={previousLoops}
            passages={passages}
            copyLoop={(loop) => setPassages((items) => [loop, ...items])}
            finishReview={() => setPreviousLoops(null)}
            confirmSection={confirmSection}
            onPart={handleSelectMyPart}
            onChoose={handleOpenSavedJob}
            onEnter={() => {
              setLyrics(false)
              setHome(false)
            }}
            onPitch={cue}
            onLibrary={showSongs}
            onPreset={handleApplyPreset}
            preset={(['my-solo', 'my-loud', 'my-muted'] as const).find((id) => {
              const mix = buildPresetMix(payload, myPartId, id, partMix)
              return Object.entries(mix).every(
                ([key, v]) =>
                  v.gain === partMix[key]?.gain &&
                  v.muted === partMix[key]?.muted &&
                  v.solo === partMix[key]?.solo
              )
            })}
            looping={loopEnabled}
            onRestart={() => {
              changeRange(1, payload.score.measures.length, false, tempoScale)
              setHome(false)
              engine.unlock()
              void engine.play(payload.score)
            }}
            onStart={() => {
              setHome(false)
              handlePlayPause()
            }}
            onRange={(passage) => {
              changeRange(passage.start, passage.end, true, passage.speed)
              setHome(false)
              engine.unlock()
              void engine.play(payload.score)
            }}
          />
        )}
      </div>
      {preparing && payload && myPartId && (
        <Prepare
          editions={savedJobs.filter((j) => j.edition)}
          source={payload}
          partId={myPartId}
          passages={passages}
          warnings={reviews.length}
          close={() => setPreparing(false)}
          onReady={(next) => {
            applyNewScorePayload(next)
            void refreshSavedJobs()
          }}
        />
      )}
      {songsOpen && (
        <Songs
          tabletOrigin={tabletOrigin}
          current={payload}
          resume={
            payload?.job.edition && myPartObj && !confirmSection && (resumeReady || !home)
              ? {
                  label:
                    myPartObj.name +
                    ' · Bar ' +
                    (measure?.printed ?? snapshot.currentMeasure) +
                    ' · ' +
                    Math.round(tempoScale * 100) +
                    '%',
                  play: () => {
                    setSongsOpen(false)
                    setHome(false)
                    handlePlayPause()
                  }
                }
              : undefined
          }
          jobs={savedJobs}
          plan={plan}
          close={() => setSongsOpen(false)}
          add={() => {
            setSongsOpen(false)
            openLibrary()
          }}
          open={handleOpenSavedJob}
          loadCopy={(p) => applyNewScorePayload(p, undefined, true)}
          refresh={refreshSavedJobs}
        />
      )}
      <UploadModal
        showSongs={showSongs}
        current={payload}
        offline={offline}
        onOpenCopy={(copy) => applyNewScorePayload(copy, undefined, true)}
        isOpen={uploadOpen}
        omrAvailable={omrStatus.available}
        omrReason={omrStatus.reason}
        samples={samples}
        savedJobs={savedJobs}
        onClose={() => setUploadOpen(false)}
        onScoreLoaded={(loaded, sampleId) => {
          applyNewScorePayload(loaded, sampleId)
          void refreshSavedJobs()
        }}
        onSelectSample={handleSelectSample}
        onOpenSavedJob={handleOpenSavedJob}
      />

      <DiagnosticsDrawer
        editable={!offline && !edition}
        busy={isPatching}
        error={patchError}
        apply={handleApplyPatch}
        undo={handleUndoLast}
        redo={redo.length ? () => handleApplyPatch(redo[0], true) : undefined}
        reviews={reviews}
        onPlayFromBar={playFromBar}
        isOpen={diagnosticsOpen}
        payload={payload}
        onClose={() => setDiagnosticsOpen(false)}
        onExportMusicXml={handleExportMusicXml}
      />
    </div>
  )
}
