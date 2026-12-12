import { useCallback, useEffect, useRef, useState } from 'react'
import type { NormalizedNote, NormalizedScore } from '@notetool/shared'
import { OpenSheetMusicDisplay, Pitch } from 'opensheetmusicdisplay'
import type { AudioProvider, PartMixSettings } from '../audio/audio-provider'

interface ScoreCanvasProps {
  focusId: string | null
  musicXml: string | null
  score: NormalizedScore | null
  zoom: number
  editMode: boolean
  selectedNoteId: string | null
  myPartId: string | null
  partMix: Record<string, PartMixSettings>
  audioEngine: AudioProvider
  pickBar?: (bar: number) => void
  onSelectNote: (note: NormalizedNote) => void
}

interface TaggedNoteRef {
  note: NormalizedNote
  element: SVGGElement
}

interface MeasureRectRef {
  measureNumber: number
  startQuarter: number
  element: SVGGElement
}

interface PartElementRef {
  partId: string
  element: SVGElement
}

interface StaffBand {
  svg: SVGSVGElement
  partId: string
  x: number
  y: number
  width: number
  height: number
  labelElements: SVGTextElement[]
}

interface SvgBox {
  x: number
  y: number
  width: number
  height: number
}

function elementBoxInSvg(svg: SVGSVGElement, el: SVGGraphicsElement): SvgBox | null {
  const ctm = svg.getScreenCTM()
  const rect = el.getBoundingClientRect()
  if (!ctm || (rect.width === 0 && rect.height === 0)) return null
  const inv = ctm.inverse()
  const pt1 = svg.createSVGPoint()
  pt1.x = rect.left
  pt1.y = rect.top
  const tl = pt1.matrixTransform(inv)

  const pt2 = svg.createSVGPoint()
  pt2.x = rect.right
  pt2.y = rect.bottom
  const br = pt2.matrixTransform(inv)

  return {
    x: tl.x,
    y: tl.y,
    width: Math.max(0, br.x - tl.x),
    height: Math.max(0, br.y - tl.y)
  }
}

function matchGraphicalNoteToNormalized(
  score: NormalizedScore,
  partId: string,
  measureNumber: number,
  startQuarter: number,
  writtenMidi: number | undefined,
  isRest: boolean,
  usedIds: Set<string>
): NormalizedNote | null {
  const part = score.parts.find((p) => p.id === partId)
  if (!part) return null

  const candidates = part.notes.filter(
    (n) =>
      !usedIds.has(n.id) &&
      n.measureNumber === measureNumber &&
      Math.abs(n.startQuarter - startQuarter) < 0.02
  )
  if (candidates.length === 0) return null

  if (!isRest && writtenMidi !== undefined) {
    const exactPitch = candidates.find(
      (n) => !n.isRest && (n.writtenMidi === writtenMidi || n.soundingMidi === writtenMidi)
    )
    if (exactPitch) return exactPitch
  }

  const sameRestKind = candidates.find((n) => n.isRest === isRest)
  return sameRestKind ?? candidates[0]
}

export function ScoreCanvas({
  focusId,
  musicXml,
  score,
  zoom,
  editMode,
  selectedNoteId,
  myPartId,
  partMix,
  audioEngine,
  pickBar,
  onSelectNote
}: ScoreCanvasProps) {
  const paneRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const osmdRef = useRef<OpenSheetMusicDisplay | null>(null)
  const taggedNotesRef = useRef<TaggedNoteRef[]>([])
  const measureRefsRef = useRef<MeasureRectRef[]>([])
  const partElementsRef = useRef<PartElementRef[]>([])
  const staffBandsRef = useRef<StaffBand[]>([])
  const cursorStepQuartersRef = useRef<number[]>([])
  const cursorStepsMonotonicRef = useRef<boolean>(true)
  const currentCursorStepIdxRef = useRef<number>(-1)

  const scoreRef = useRef<NormalizedScore | null>(score)
  scoreRef.current = score
  const selectedNoteIdRef = useRef<string | null>(selectedNoteId)
  selectedNoteIdRef.current = selectedNoteId
  const myPartIdRef = useRef<string | null>(myPartId)
  myPartIdRef.current = myPartId
  const partMixRef = useRef<Record<string, PartMixSettings>>(partMix)
  partMixRef.current = partMix

  const [renderError, setRenderError] = useState<string | null>(null)
  const [isRendering, setIsRendering] = useState(false)

  const applyPartHighlights = useCallback(() => {
    const container = containerRef.current
    if (!container) return

    const activeMyPartId = myPartIdRef.current
    const mix = partMixRef.current
    const anySolo = Object.values(mix).some((m) => m.solo)

    // 1. Remove old My Part highlight rectangles and amber label markers
    const oldRects = container.querySelectorAll('[data-mypart-highlight="true"]')
    for (let i = 0; i < oldRects.length; i += 1) {
      oldRects[i].parentNode?.removeChild(oldRects[i])
    }
    const oldLabels = container.querySelectorAll('[data-mypart-label="true"]')
    for (let i = 0; i < oldLabels.length; i += 1) {
      oldLabels[i].removeAttribute('data-mypart-label')
    }

    // 2. Insert yellow highlighter bands behind active My Part staves
    const bands = staffBandsRef.current
    const svgNs = 'http://www.w3.org/2000/svg'
    for (let i = 0; i < bands.length; i += 1) {
      const band = bands[i]
      if (!activeMyPartId || band.partId !== activeMyPartId) continue

      const rect = document.createElementNS(svgNs, 'rect')
      rect.setAttribute('data-mypart-highlight', 'true')
      rect.setAttribute('x', String(band.x))
      rect.setAttribute('y', String(band.y))
      rect.setAttribute('width', String(band.width))
      rect.setAttribute('height', String(band.height))
      rect.setAttribute('rx', '5')
      rect.setAttribute('fill', '#FDE047')
      rect.setAttribute('fill-opacity', '0.42')
      rect.setAttribute('stroke', '#F59E0B')
      rect.setAttribute('stroke-opacity', '0.45')
      rect.setAttribute('stroke-width', '1')
      rect.setAttribute('pointer-events', 'none')

      if (band.svg.firstChild) {
        band.svg.insertBefore(rect, band.svg.firstChild)
      } else {
        band.svg.appendChild(rect)
      }

      for (let lIdx = 0; lIdx < band.labelElements.length; lIdx += 1) {
        band.labelElements[lIdx].setAttribute('data-mypart-label', 'true')
      }
    }

    // 3. Dim muted or non-soloed staves & labels
    const partEls = partElementsRef.current
    for (let i = 0; i < partEls.length; i += 1) {
      const item = partEls[i]
      const partState = mix[item.partId]
      const isMuted = Boolean(partState?.muted || (anySolo && !partState?.solo))
      if (isMuted) {
        item.element.setAttribute('data-muted-part', 'true')
      } else {
        item.element.removeAttribute('data-muted-part')
      }
    }
  }, [])

  const indexRenderedSvg = useCallback(
    (osmd: OpenSheetMusicDisplay) => {
      const currentScore = scoreRef.current
      if (!currentScore || !osmd.GraphicSheet?.MeasureList) return

      const usedNoteIds = new Set<string>()
      const measureList = osmd.GraphicSheet.MeasureList
      const nextNotes: TaggedNoteRef[] = []
      const nextMeasures: MeasureRectRef[] = []
      const nextPartElements: PartElementRef[] = []

      const systemIds = new WeakMap<object, number>()
      let nextSystemSeq = 1
      const svgIds = new WeakMap<SVGSVGElement, number>()
      let nextSvgSeq = 1

      interface BandAccumulator {
        svg: SVGSVGElement
        partId: string
        minX: number
        maxX: number
        minY: number
        maxY: number
      }
      const bandAccMap = new Map<string, BandAccumulator>()
      const activeSvgs = new Set<SVGSVGElement>()

      for (let mIdx = 0; mIdx < measureList.length; mIdx += 1) {
        const staffRow = measureList[mIdx] ?? []
        const timing = currentScore.measures[mIdx]

        for (let sIdx = 0; sIdx < staffRow.length; sIdx += 1) {
          const gMeasure = staffRow[sIdx]
          if (!gMeasure) continue

          const measureEl = (
            gMeasure as unknown as { getSVGGElement?: () => SVGGElement | null }
          ).getSVGGElement?.()
          const partId =
            gMeasure.ParentStaff?.ParentInstrument?.IdString ??
            focusId ??
            currentScore.parts[sIdx]?.id ??
            ''
          const measureNumber = timing?.measureNumber ?? gMeasure.MeasureNumber

          if (measureEl && measureNumber > 0) {
            measureEl.setAttribute('data-measure-number', String(measureNumber))
            if (partId) {
              measureEl.setAttribute('data-part-id', partId)
              nextPartElements.push({ partId, element: measureEl })
            }
            nextMeasures.push({
              measureNumber,
              startQuarter: timing?.startQuarter ?? 0,
              element: measureEl
            })

            const ownerSvg = measureEl.ownerSVGElement
            if (ownerSvg && partId) {
              activeSvgs.add(ownerSvg)
              let svgIdx = svgIds.get(ownerSvg)
              if (!svgIdx) {
                svgIdx = nextSvgSeq
                nextSvgSeq += 1
                svgIds.set(ownerSvg, svgIdx)
              }

              const sysObj = gMeasure.ParentMusicSystem as unknown as object | undefined
              let sysId = 0
              if (sysObj) {
                const existing = systemIds.get(sysObj)
                if (existing) {
                  sysId = existing
                } else {
                  sysId = nextSystemSeq
                  nextSystemSeq += 1
                  systemIds.set(sysObj, sysId)
                }
              }

              const fullBox = elementBoxInSvg(ownerSvg, measureEl)
              const staveNode = measureEl.querySelector(
                '.vf-stave'
              ) as SVGGraphicsElement | null
              const staveBox = staveNode ? elementBoxInSvg(ownerSvg, staveNode) : null

              if (fullBox) {
                const verticalSource = staveBox ?? fullBox
                const key = `${svgIdx}:${sysId}:${partId}`
                const existing = bandAccMap.get(key)
                if (!existing) {
                  bandAccMap.set(key, {
                    svg: ownerSvg,
                    partId,
                    minX: fullBox.x,
                    maxX: fullBox.x + fullBox.width,
                    minY: verticalSource.y,
                    maxY: verticalSource.y + verticalSource.height
                  })
                } else {
                  existing.minX = Math.min(existing.minX, fullBox.x)
                  existing.maxX = Math.max(existing.maxX, fullBox.x + fullBox.width)
                  existing.minY = Math.min(existing.minY, verticalSource.y)
                  existing.maxY = Math.max(
                    existing.maxY,
                    verticalSource.y + verticalSource.height
                  )
                }
              }
            }
          }

          const staffEntries = gMeasure.staffEntries ?? []
          for (let seIdx = 0; seIdx < staffEntries.length; seIdx += 1) {
            const staffEntry = staffEntries[seIdx]
            const gVoices = staffEntry.graphicalVoiceEntries ?? []
            for (let gvIdx = 0; gvIdx < gVoices.length; gvIdx += 1) {
              const gNotes = gVoices[gvIdx].notes ?? []
              for (let gnIdx = 0; gnIdx < gNotes.length; gnIdx += 1) {
                const gNote = gNotes[gnIdx]
                const svgEl = (
                  gNote as unknown as { getSVGGElement?: () => SVGGElement | null }
                ).getSVGGElement?.()
                const srcNote = gNote.sourceNote
                if (!svgEl || !srcNote) continue

                const isRest = srcNote.isRest()
                let startQuarter = timing?.startQuarter ?? 0
                try {
                  startQuarter = srcNote.getAbsoluteTimestamp().RealValue * 4
                } catch {
                  // Keep measure fallback
                }

                let writtenMidi: number | undefined
                if (!isRest && srcNote.Pitch) {
                  try {
                    const octDiff = Pitch?.OctaveXmlDifference ?? 3
                    writtenMidi =
                      (srcNote.Pitch.Octave + octDiff + 1) * 12 +
                      srcNote.Pitch.FundamentalNote +
                      srcNote.Pitch.AccidentalHalfTones
                  } catch {
                    writtenMidi = undefined
                  }
                }

                const matched = matchGraphicalNoteToNormalized(
                  currentScore,
                  partId,
                  measureNumber,
                  startQuarter,
                  writtenMidi,
                  isRest,
                  usedNoteIds
                )
                if (matched) {
                  usedNoteIds.add(matched.id)
                  svgEl.setAttribute('data-note-id', matched.id)
                  if (selectedNoteIdRef.current && matched.id === selectedNoteIdRef.current) {
                    svgEl.setAttribute('data-selected-note', 'true')
                  }
                  nextNotes.push({ note: matched, element: svgEl })
                }
              }
            }
          }
        }
      }

      // Build padded staff bands and link left-margin part label <text> nodes once
      const nextBands: StaffBand[] = []
      const bandsBySvg = new Map<SVGSVGElement, StaffBand[]>()
      bandAccMap.forEach((acc) => {
        const band: StaffBand = {
          svg: acc.svg,
          partId: acc.partId,
          x: Math.max(0, acc.minX - 6),
          y: Math.max(0, acc.minY - 6),
          width: Math.max(10, acc.maxX - acc.minX + 12),
          height: Math.max(16, acc.maxY - acc.minY + 12),
          labelElements: []
        }
        nextBands.push(band)
        const list = bandsBySvg.get(acc.svg)
        if (list) list.push(band)
        else bandsBySvg.set(acc.svg, [band])
      })

      activeSvgs.forEach((svg) => {
        const svgBands = bandsBySvg.get(svg)
        if (!svgBands || svgBands.length === 0) return

        // Find minimum system x per staff group on this page to detect left-margin part labels
        const textNodes = svg.querySelectorAll('text')
        for (let tIdx = 0; tIdx < textNodes.length; tIdx += 1) {
          const textEl = textNodes[tIdx] as SVGTextElement
          const content = (textEl.textContent ?? '').trim()
          if (!content || /^\d+$/.test(content)) continue

          const tBox = elementBoxInSvg(svg, textEl)
          if (!tBox) continue
          const tCenterY = tBox.y + tBox.height / 2
          const tRightX = tBox.x + tBox.width

          let matchedBand: StaffBand | null = null
          let bestVerticalDist = Infinity
          for (let bIdx = 0; bIdx < svgBands.length; bIdx += 1) {
            const band = svgBands[bIdx]
            if (tRightX > band.x + 14) continue
            const bandCenterY = band.y + band.height / 2
            const dist = Math.abs(tCenterY - bandCenterY)
            if (
              tCenterY >= band.y - 16 &&
              tCenterY <= band.y + band.height + 16 &&
              dist < bestVerticalDist
            ) {
              bestVerticalDist = dist
              matchedBand = band
            }
          }

          if (matchedBand) {
            matchedBand.labelElements.push(textEl)
            nextPartElements.push({ partId: matchedBand.partId, element: textEl })
          }
        }
      })

      taggedNotesRef.current = nextNotes
      measureRefsRef.current = nextMeasures
      partElementsRef.current = nextPartElements
      staffBandsRef.current = nextBands

      // Pre-index OSMD cursor stops in NormalizedScore's exact quarter-note coordinates
      // (without calling cursor.update(), so zero DOM thrashing during indexing).
      const nextCursorSteps: number[] = []
      let isMonotonic = true
      const cursor = osmd.cursor
      if (cursor) {
        cursor.resetIterator()
        const iter = cursor.iterator
        let stepGuard = 0
        while (iter && !iter.EndReached && stepGuard < 50000) {
          const mIdx = iter.CurrentMeasureIndex
          const mTiming = currentScore.measures[mIdx]
          const relQ = iter.CurrentRelativeInMeasureTimestamp
            ? iter.CurrentRelativeInMeasureTimestamp.RealValue * 4
            : 0
          const stepQ = mTiming
            ? mTiming.startQuarter + relQ
            : iter.currentTimeStamp
              ? iter.currentTimeStamp.RealValue * 4
              : 0
          if (
            nextCursorSteps.length > 0 &&
            stepQ < nextCursorSteps[nextCursorSteps.length - 1] - 1e-4
          ) {
            isMonotonic = false
          }
          nextCursorSteps.push(stepQ)
          iter.moveToNextVisibleVoiceEntry(false)
          stepGuard += 1
        }
        cursor.resetIterator()
      }
      cursorStepQuartersRef.current = nextCursorSteps
      cursorStepsMonotonicRef.current = isMonotonic
      currentCursorStepIdxRef.current = -1

      applyPartHighlights()
    },
    [applyPartHighlights, focusId]
  )

  // Highlight selected note SVG element without triggering OSMD re-render
  useEffect(() => {
    const refs = taggedNotesRef.current
    for (let i = 0; i < refs.length; i += 1) {
      const item = refs[i]
      if (selectedNoteId && item.note.id === selectedNoteId) {
        item.element.setAttribute('data-selected-note', 'true')
      } else {
        item.element.removeAttribute('data-selected-note')
      }
    }
  }, [selectedNoteId])

  // Re-apply My Part highlight & muted dimming instantaneously without calling osmd.render()
  useEffect(() => {
    if (!isRendering) {
      applyPartHighlights()
    }
  }, [myPartId, partMix, isRendering, applyPartHighlights])

  // Re-engrave only when the score, zoom, or displayed staff changes.
  useEffect(() => {
    const container = containerRef.current
    if (!container || !musicXml || !scoreRef.current) return

    let cancelled = false
    setRenderError(null)
    setIsRendering(true)

    if (osmdRef.current) {
      try {
        osmdRef.current.destroy()
      } catch {
        // Ignore
      }
      osmdRef.current = null
    }
    container.innerHTML = ''
    taggedNotesRef.current = []
    measureRefsRef.current = []
    partElementsRef.current = []
    staffBandsRef.current = []
    cursorStepQuartersRef.current = []
    cursorStepsMonotonicRef.current = true
    currentCursorStepIdxRef.current = -1

    const osmd = new OpenSheetMusicDisplay(container, {
      autoResize: true,
      backend: 'svg',
      drawTitle: false,
      drawSubtitle: false,
      drawComposer: false,
      drawPartNames: true,
      drawMeasureNumbers: true,
      followCursor: false,
      drawingParameters: 'default',
      cursorsOptions: [
        {
          type: 0,
          color: '#4338CA',
          alpha: 0.35,
          follow: false
        }
      ]
    })
    osmd.OnRender = () => {
      if (!cancelled) {
        indexRenderedSvg(osmd)
      }
    }
    osmdRef.current = osmd

    // Paint the loading status before synchronous engraving on slower tablets.
    new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    )
      .then(() => (cancelled ? undefined : osmd.load(musicXml)))
      .then(() => {
        if (cancelled) return
        if (focusId) {
          if (!osmd.Sheet.Instruments.some((i) => i.IdString === focusId)) {
            throw new Error('Part unavailable. Switch back to Full score.')
          }
          for (const instrument of osmd.Sheet.Instruments) {
            instrument.Visible = instrument.IdString === focusId
          }
        }
        osmd.Zoom = zoom
        osmd.render()

        if (osmd.cursor) {
          osmd.cursor.hide()
        }
        setIsRendering(false)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        if (
          err &&
          typeof err === 'object' &&
          (err as { name?: string }).name === 'AbortError'
        ) {
          return
        }
        setRenderError(err instanceof Error ? err.message : 'Failed to render sheet music.')
        setIsRendering(false)
      })

    return () => {
      cancelled = true
      if (osmdRef.current) {
        try {
          osmdRef.current.destroy()
        } catch {
          // Ignore
        }
        osmdRef.current = null
      }
    }
  }, [musicXml, zoom, focusId, indexRenderedSvg])

  // 60fps cursor sync loop: only mutates DOM / reads layout when active note step changes
  useEffect(() => {
    let rafId = 0
    let lastMeasure = 0
    let lastPart: string | null = null
    let previousMeasures = measureRefsRef.current

    const findDesiredStepIndex = (
      steps: number[],
      targetQuarter: number,
      monotonic: boolean
    ): number => {
      if (steps.length === 0) return -1
      // Keep cursor on the latest step whose onset <= targetQuarter (+ small visual tolerance)
      const threshold = targetQuarter + 0.015
      if (monotonic) {
        let lo = 0
        let hi = steps.length - 1
        let best = 0
        while (lo <= hi) {
          const mid = (lo + hi) >> 1
          if (steps[mid] <= threshold) {
            best = mid
            lo = mid + 1
          } else {
            hi = mid - 1
          }
        }
        return best
      }
      let best = 0
      for (let i = 0; i < steps.length; i += 1) {
        if (steps[i] <= threshold) best = i
      }
      return best
    }

    const syncCursor = () => {
      const osmd = osmdRef.current
      const cursor = osmd?.cursor
      if (osmd && cursor && !isRendering) {
        const snap = audioEngine.getSnapshot()
        const refs = measureRefsRef.current
        if (
          refs !== previousMeasures ||
          lastMeasure !== snap.currentMeasure ||
          lastPart !== myPartIdRef.current
        ) {
          const staff = refs.find(
            (m) =>
              m.measureNumber === snap.currentMeasure &&
              m.element.getAttribute('data-part-id') === myPartIdRef.current
          )
          if (staff) {
            const rect = staff.element.getBoundingClientRect()
            const pane = paneRef.current
            if (pane) {
              const bounds = pane.getBoundingClientRect()
              if (rect.top < bounds.top + 16 || rect.bottom > bounds.bottom - 16) {
                pane.scrollTop += (rect.top + rect.bottom - bounds.top - bounds.bottom) / 2
              }
            }
          }
          lastMeasure = snap.currentMeasure
          lastPart = myPartIdRef.current
          previousMeasures = refs
        }
        if (snap.status === 'stopped' || snap.isCountIn) {
          if (!cursor.hidden) {
            cursor.hide()
          }
          currentCursorStepIdxRef.current = -1
        } else {
          const steps = cursorStepQuartersRef.current
          if (steps.length > 0 && cursor.iterator) {
            const desiredIdx = findDesiredStepIndex(
              steps,
              snap.currentQuarter,
              cursorStepsMonotonicRef.current
            )
            const prevIdx = currentCursorStepIdxRef.current
            const wasHidden = cursor.hidden

            if (desiredIdx >= 0 && (desiredIdx !== prevIdx || wasHidden)) {
              let idx = prevIdx
              if (idx < 0 || cursor.iterator.EndReached) {
                cursor.resetIterator()
                idx = 0
              } else if (desiredIdx < idx) {
                if (idx - desiredIdx <= 24) {
                  while (idx > desiredIdx && !cursor.iterator.FrontReached) {
                    cursor.iterator.moveToPreviousVisibleVoiceEntry(false)
                    idx -= 1
                  }
                } else {
                  cursor.resetIterator()
                  idx = 0
                }
              }

              while (idx < desiredIdx && !cursor.iterator.EndReached) {
                cursor.iterator.moveToNextVisibleVoiceEntry(false)
                idx += 1
              }

              currentCursorStepIdxRef.current = idx
              if (wasHidden) {
                cursor.show()
              } else {
                cursor.update()
              }
            }
          }
        }
      }
      rafId = window.requestAnimationFrame(syncCursor)
    }

    rafId = window.requestAnimationFrame(syncCursor)
    return () => {
      window.cancelAnimationFrame(rafId)
    }
  }, [audioEngine, isRendering])

  const handleCanvasClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!score || isRendering) return
    const clientX = event.clientX
    const clientY = event.clientY

    if (editMode) {
      let bestNote: NormalizedNote | null = null
      let bestDist = 28

      const refs = taggedNotesRef.current
      for (let i = 0; i < refs.length; i += 1) {
        const rect = refs[i].element.getBoundingClientRect()
        if (rect.width === 0 && rect.height === 0) continue
        const cx = rect.left + rect.width / 2
        const cy = rect.top + rect.height / 2
        const dist = Math.hypot(clientX - cx, clientY - cy)
        if (dist <= bestDist) {
          bestDist = dist
          bestNote = refs[i].note
        }
      }

      if (bestNote) {
        onSelectNote(bestNote)
      }
      return
    }

    const measures = measureRefsRef.current
    for (let i = 0; i < measures.length; i += 1) {
      const m = measures[i]
      const rect = m.element.getBoundingClientRect()
      if (
        clientX >= rect.left - 8 &&
        clientX <= rect.right + 8 &&
        clientY >= rect.top - 20 &&
        clientY <= rect.bottom + 20
      ) {
        if (pickBar) pickBar(m.measureNumber)
        else audioEngine.seekQuarter(m.startQuarter)
        return
      }
    }
  }

  return (
    <div ref={paneRef} className="flex-1 overflow-y-auto touch-scroll p-1 sm:p-2">
      {editMode && (
        <div className="max-w-5xl mx-auto mb-3 rounded-xl bg-mypart-100 border border-mypart-300 px-4 py-2.5 text-xs sm:text-sm font-medium text-mypart-700 flex items-center justify-between gap-2">
          <span>
            <strong>Edit Mode active:</strong> Tap any note head on the score to adjust pitch,
            accidental, duration, lyric, or part.
          </span>
        </div>
      )}

      {!musicXml && (
        <div className="max-w-3xl mx-auto mt-10 rounded-2xl bg-surface border border-border p-8 text-center shadow-sm">
          <h3 className="text-lg font-bold text-ink mb-2">No Score Loaded</h3>
          <p className="text-sm text-muted">
            Open the <strong>music library</strong> above to upload a scanned choir PDF, import
            MusicXML / .mxl, or load a rehearsal sample.
          </p>
        </div>
      )}

      {renderError && (
        <div className="max-w-4xl mx-auto mb-4 rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-800">
          Could not render score: {renderError}
        </div>
      )}

      <div
        onClick={handleCanvasClick}
        className={`osmd-score-container relative max-w-[1200px] mx-auto bg-white rounded-2xl border border-border shadow-sm p-1 sm:p-2 min-h-[420px] ${
          editMode ? 'edit-mode-active' : 'cursor-pointer'
        }`}
      >
        {isRendering && (
          <div
            role="status"
            className="sticky top-8 text-sm font-semibold text-brand-700 py-8 text-center animate-pulse"
          >
            Preparing sheet music…
          </div>
        )}
        <div ref={containerRef} className="w-full" />
      </div>
    </div>
  )
}
