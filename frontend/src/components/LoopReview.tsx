import { useState } from 'react'
import type { MeasureTiming } from '@notetool/shared'
import type { Passage } from '../practice'
import { barLabel, suggestBar } from '../bar-labels'

export interface PreviousLoops {
  title: string
  measures: MeasureTiming[]
  loops: Passage[]
}

export function LoopReview({
  previous,
  measures,
  current,
  save,
  close
}: {
  previous: PreviousLoops
  measures: MeasureTiming[]
  current: Passage[]
  save: (loop: Passage) => void
  close: () => void
}) {
  const [rows, setRows] = useState(() =>
    previous.loops.map((loop) => ({
      ...loop,
      start: suggestBar(previous.measures[loop.start - 1], measures),
      end: suggestBar(previous.measures[loop.end - 1], measures),
      copied: false
    }))
  )
  const options = [
    <option value={0} key={0}>
      Choose bar
    </option>,
    ...measures.map((m) => (
      <option key={m.measureNumber} value={m.measureNumber}>
        {barLabel(m)}
      </option>
    ))
  ]
  return (
    <section className="rounded-xl bg-brand-50 p-4 mt-4 text-sm">
      <h2 className="font-bold">Review your loops from {previous.title}</h2>
      <p className="mt-1">
        Check each range against the new score. Only confirmed loops are copied. Notes stay
        with the earlier edition.
      </p>
      {rows.map((row, i) => {
        const old = previous.loops[i]
        const duplicate = current.some((item) => item.name === row.name.trim())
        const update = (patch: Partial<typeof row>) =>
          setRows((all) => all.map((item, k) => (k === i ? { ...item, ...patch } : item)))
        return (
          <div key={i} className="mt-3 border-t border-brand-100 pt-3">
            <strong>
              {old.name} · {Math.round(row.speed * 100)}%
            </strong>
            {row.copied ? (
              <p>Copied to this edition.</p>
            ) : (
              <>
                <p>
                  Previously {barLabel(previous.measures[old.start - 1])} –{' '}
                  {barLabel(previous.measures[old.end - 1])}
                </p>
                <div className="grid grid-cols-2 gap-3 mt-2">
                  <label>
                    New first bar
                    <select
                      className="field"
                      value={row.start}
                      onChange={(e) => update({ start: Number(e.target.value) })}
                    >
                      {options}
                    </select>
                  </label>
                  <label>
                    New last bar
                    <select
                      className="field"
                      value={row.end}
                      onChange={(e) => update({ end: Number(e.target.value) })}
                    >
                      {options}
                    </select>
                  </label>
                </div>
                <label>
                  Loop name
                  <input
                    className="field"
                    maxLength={60}
                    value={row.name}
                    onChange={(e) => update({ name: e.target.value })}
                  />
                </label>
                {duplicate && (
                  <p>That name is already in use. Rename the copy to keep both.</p>
                )}
                {!!row.end && row.end < row.start && (
                  <p>Choose an end bar at or after the first bar.</p>
                )}
                <button
                  className="rounded-xl bg-brand-600 text-white font-semibold px-4 mt-2 disabled:opacity-50"
                  disabled={!row.start || row.end < row.start || duplicate || !row.name.trim()}
                  onClick={() => {
                    save({
                      name: row.name.trim(),
                      start: row.start,
                      end: row.end,
                      speed: row.speed
                    })
                    update({ copied: true })
                  }}
                >
                  Confirm and copy loop
                </button>
              </>
            )}
          </div>
        )
      })}
      <button className="text-brand-700 font-semibold mt-2" onClick={close}>
        Finish review
      </button>
    </section>
  )
}
