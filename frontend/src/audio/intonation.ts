// YIN cumulative mean normalized difference. Reject unvoiced frames and
// refine the first credible local minimum to a fraction of a sample.
export function estimateMidi(frame: Float32Array, rate: number): number | null {
  const limit = Math.min(Math.floor(frame.length / 2), Math.ceil(rate / 60))
  const span = frame.length - limit
  let energy = 0
  for (let i = 0; i < span; i += 3) energy += frame[i] * frame[i]
  if ((energy * 3) / span < 0.000025) return null
  let sum = 0,
    prior = 1,
    prev = 1
  for (let lag = 1; lag <= limit; lag++) {
    let diff = 0
    for (let i = 0; i < span; i += 3) diff += (frame[i] - frame[i + lag]) ** 2
    sum += diff
    const value = sum ? (lag * diff) / sum : 1
    if (lag > rate / 1200 && prev < 0.16 && prior > prev && value >= prev) {
      const period = lag - 1 + (0.5 * (prior - value)) / (prior + value - 2 * prev)
      return 69 + 12 * Math.log2(rate / (period * 440))
    }
    prior = prev
    prev = value
  }
  return null
}

export function pitchName(midi: number, fi: boolean) {
  const n = Math.round(midi)
  return (
    ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', fi ? 'H' : 'B'][n % 12] +
    (Math.floor(n / 12) - 1)
  )
}
