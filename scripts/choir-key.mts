import { randomBytes, createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
const [, , file, role] = process.argv
if (!file || !['singer', 'director'].includes(role))
  throw Error('Usage: node scripts/choir-key.mts keys.json singer|director')
const keys = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
const key = randomBytes(18).toString('base64url')
const id = createHash('sha256').update(key).digest('hex')
keys[id] = role
writeFileSync(file + '.new', JSON.stringify(keys, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
renameSync(file + '.new', file)
console.log('Key ID', id)
console.log('Private choir key (shown once)', key)
