let idCounter = 0

/**
 * Generates a collision-resistant ID without relying on crypto.randomUUID(),
 * which is unavailable in non-HTTPS contexts on iOS/iPadOS Safari 15 over LAN HTTP.
 */
export function generateId(prefix = 'id'): string {
  idCounter = (idCounter + 1) % 1000000
  const timePart = Date.now().toString(36)
  const countPart = idCounter.toString(36)
  const randPart = Math.floor(Math.random() * 0x1000000).toString(36)
  return `${prefix}-${timePart}-${countPart}-${randPart}`
}
