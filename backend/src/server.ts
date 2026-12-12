import os from 'node:os'
import { buildApp } from './app.js'

function getLanAddresses(): string[] {
  const nets = os.networkInterfaces()
  const addrs: string[] = []
  for (const name of Object.keys(nets)) {
    const entries = nets[name] ?? []
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i]
      if (entry.family === 'IPv4' && !entry.internal) {
        addrs.push(entry.address)
      }
    }
  }
  return addrs
}

async function start() {
  const { app, config } = await buildApp({ logger: true })

  try {
    await app.listen({ port: config.port, host: config.host })
    const lanIps = getLanAddresses()
    console.log(`Choir Noter API listening on http://localhost:${config.port}`)
    if (lanIps.length > 0) {
      console.log(
        `Tablet LAN access: ${lanIps.map((ip) => `http://${ip}:${config.port}`).join(', ')}`
      )
    }
  } catch (err) {
    app.log.error(err)
    process.exit(1)
  }
}

void start()
