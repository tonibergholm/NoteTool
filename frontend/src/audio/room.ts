export type Room = 'dry' | 'studio' | 'hall' | 'church'

// Short all-pass stages diffuse the wet signal without blurring the direct sound.
const diffusion = [0.0071, 0.0113, 0.0179]
const scatter = 0.61
// Parallel, damped reflections. Use identical delay lengths and decay in
// the Web Audio graph and in downloaded mono practice tracks.
function reflections(room: Room) {
  if (room === 'dry') return []
  if (room === 'hall') {
    return [23, 31, 39, 47, 59, 67, 73, 83].map((ms, i) => ({
      delay: ms / 1000,
      feedback: 0.001 ** (ms / 1480),
      gain: (i % 2 ? -1 : 1) * 0.128
    }))
  }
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
  let destination = output
  if (room === 'hall') {
    for (const seconds of diffusion.slice().reverse()) {
      const stage = ctx.createGain()
      const delay = ctx.createDelay()
      delay.delayTime.value = seconds
      const direct = ctx.createGain()
      direct.gain.value = -scatter
      const feedback = ctx.createGain()
      feedback.gain.value = scatter
      const delayed = ctx.createGain()
      delayed.gain.value = 1 - scatter ** 2
      stage.connect(direct).connect(destination)
      stage.connect(delay)
      delay.connect(feedback).connect(delay)
      delay.connect(delayed).connect(destination)
      nodes.push(stage, delay, direct, feedback, delayed)
      destination = stage
    }
  }
  const sends: DelayNode[] = []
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
    wet.connect(destination)
    sends.push(delay)
    nodes.push(delay, low, feedback, wet)
  }
  return () => {
    for (const send of sends) input.disconnect(send)
    for (const node of nodes) node.disconnect()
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
  const stages =
    room === 'hall'
      ? diffusion.map((seconds) => new Float32Array(Math.round(seconds * rate)))
      : []
  for (let i = 0; i < samples.length; i++) {
    const dry = samples[i]
    let wet = 0
    for (const t of taps) {
      t.last += 0.72 * (t.line[t.pos] - t.last)
      t.line[t.pos] = dry + t.last * t.feedback
      wet += t.last * t.gain
      if (++t.pos === t.line.length) t.pos = 0
    }
    for (const line of stages) {
      const j = i % line.length
      const delayed = line[j]
      line[j] = wet + delayed * scatter
      wet = delayed - scatter * line[j]
    }
    samples[i] = dry + wet
  }
}
