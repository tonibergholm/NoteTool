export type Room = 'dry' | 'studio' | 'church'
// Parallel, damped reflections. Use identical delay lengths and decay in
// the Web Audio graph and in downloaded mono practice tracks.
function reflections(room: Room) {
  if (room === 'dry') return []
  const church = room === 'church'
  return [31, 37, 43, 53, 61, 71, 79, 89].map((ms, i) => {
    const delay = ms * (church ? 0.00155 : 0.00068)
    return {
      delay,
      feedback: 0.001 ** (delay / (church ? 2.45 : 0.52)),
      gain: (i % 2 ? -1 : 1) * (church ? 0.068 : 0.043)
    }
  })
}

export function connectRoom(
  ctx: AudioContext,
  input: GainNode,
  output: AudioNode,
  room: Room
) {
  const nodes: AudioNode[] = []
  for (const tap of reflections(room)) {
    const delay = ctx.createDelay()
    delay.delayTime.value = tap.delay
    const low = ctx.createBiquadFilter()
    low.type = 'lowpass'
    low.frequency.value = 4200
    low.Q.value = -4
    const feedback = ctx.createGain(),
      wet = ctx.createGain()
    feedback.gain.value = tap.feedback
    wet.gain.value = tap.gain
    input.connect(delay)
    delay.connect(low)
    low.connect(feedback)
    feedback.connect(delay)
    low.connect(wet)
    wet.connect(output)
    nodes.push(delay, low, feedback, wet)
  }
  return () => {
    for (const node of nodes) {
      if (node instanceof DelayNode) input.disconnect(node)
      node.disconnect()
    }
  }
}

export function addRoom(samples: Float32Array, rate: number, room: Room) {
  const taps = reflections(room).map((t) => ({
    ...t,
    line: new Float32Array(Math.round(t.delay * rate)),
    pos: 0,
    last: 0
  }))
  if (!taps.length) return
  for (let i = 0; i < samples.length; i++) {
    const dry = samples[i]
    for (const t of taps) {
      t.last += 0.72 * (t.line[t.pos] - t.last)
      t.line[t.pos] = dry + t.last * t.feedback
      samples[i] += t.last * t.gain
      if (++t.pos === t.line.length) t.pos = 0
    }
  }
}
