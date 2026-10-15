#!/usr/bin/env node
// `mime` CLI — milestone 1 seed. Just enough to publish a message onto the bus
// so we can watch it arrive in a live Claude Code session as a <channel> event.
//
// Usage:
//   node src/cli.mjs send <agent> <text...>   publish to agents/<agent>/inbox
//   node src/cli.mjs tail <agent>             print messages on agents/<agent>/inbox

import mqtt from 'mqtt'
import { randomUUID } from 'node:crypto'

const BROKER = process.env.MIME_BROKER ?? 'mqtt://localhost:1883'
const FROM = process.env.MIME_FROM ?? 'cli'

const [cmd, agent, ...rest] = process.argv.slice(2)

function usage() {
  console.error('usage:\n  mime send <agent> <text...>\n  mime tail <agent>')
  process.exit(1)
}

const client = mqtt.connect(BROKER, { clientId: `mime-cli-${process.pid}`, protocolVersion: 5 })

client.on('error', (e) => {
  console.error('mqtt error:', e.message)
  process.exit(1)
})

client.on('connect', () => {
  if (cmd === 'send') {
    if (!agent || rest.length === 0) usage()
    const topic = `agents/${agent}/inbox`
    const msg = {
      id: `msg_${randomUUID().slice(0, 8)}`,
      thread_id: 'demo',
      sender: FROM, // milestone 1: client-set. Real version: server-stamped.
      recipient: topic,
      intent: 'ask',
      body: rest.join(' '),
      status: 'pending',
    }
    client.publish(topic, JSON.stringify(msg), { qos: 1 }, (err) => {
      if (err) console.error('publish failed:', err.message)
      else console.log(`sent ${msg.id} -> ${topic}`)
      client.end()
    })
  } else if (cmd === 'tail') {
    if (!agent) usage()
    const topic = `agents/${agent}/inbox`
    client.subscribe(topic, { qos: 1 }, (err) => {
      if (err) { console.error('subscribe failed:', err.message); process.exit(1) }
      console.log(`tailing ${topic} (ctrl-c to stop)`)
    })
    client.on('message', (t, p) => console.log(`${t}  ${p.toString()}`))
  } else {
    usage()
  }
})
