/**
 * Does a Rust native addon keep Rust's speed inside Node — and at what cost
 * to the event loop?
 *
 * Three things measured against the same ~719 MB corpus:
 *   1. throughput vs the pure-Node scanner (does rayon still fan out?)
 *   2. event loop lag during the async binding (should be ~0)
 *   3. event loop lag during the sync binding (the mistake, for contrast)
 *
 * Run: node bench.mjs
 */

import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const require = createRequire(import.meta.url)
const native = require('./index.js')

/** Sample the event loop every 2 ms and report the worst stall. */
function watchLoop() {
    let worst = 0
    let last = performance.now()
    const timer = setInterval(() => {
        const now = performance.now()
        worst = Math.max(worst, now - last - 2)
        last = now
    }, 2)
    timer.unref()
    return () => {
        clearInterval(timer)
        return worst
    }
}

/** The pure-JS scanner, for the throughput baseline. */
function scanWithNode() {
    const root = path.join(os.homedir(), '.claude', 'projects')
    let sessions = 0
    let bytes = 0
    for (const proj of fs.readdirSync(root)) {
        const dir = path.join(root, proj)
        if (!fs.statSync(dir).isDirectory()) continue
        for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
            const text = fs.readFileSync(path.join(dir, f), 'utf8')
            bytes += Buffer.byteLength(text)
            sessions++
            for (const line of text.split('\n')) {
                if (!line) continue
                try {
                    const d = JSON.parse(line)
                    if (d.type === 'assistant') d.message?.usage?.output_tokens
                } catch {}
            }
        }
    }
    return { sessions, bytes }
}

console.log(`cores: ${os.cpus().length}\n`)

// --- 1. throughput -----------------------------------------------------------

// Warm the page cache so the comparison is CPU, not disk.
await native.listProjects()

let t = performance.now()
const projects = JSON.parse(await native.listProjects())
const rustProjectsMs = performance.now() - t

t = performance.now()
let rustSessions = 0
for (const p of projects) {
    rustSessions += JSON.parse(await native.listSessions(p.id)).length
}
const rustSessionsMs = performance.now() - t

t = performance.now()
const nodeResult = scanWithNode()
const nodeMs = performance.now() - t

const totalMb = projects.reduce((a, p) => a + p.totalBytes, 0) / 1048576
console.log(
    `corpus: ${projects.length} projects · ${rustSessions} sessions · ${totalMb.toFixed(0)} MB on disk`
)
console.log(
    `        (${(nodeResult.bytes / 1048576).toFixed(0)} MB of transcripts actually parsed)\n`
)

console.log('吞吐')
console.log(`  Rust addon   listProjects  ${rustProjectsMs.toFixed(0).padStart(6)} ms`)
console.log(`  Rust addon   all sessions  ${rustSessionsMs.toFixed(0).padStart(6)} ms`)
console.log(`  pure Node    same work     ${nodeMs.toFixed(0).padStart(6)} ms`)
console.log(`  → ${(nodeMs / (rustProjectsMs + rustSessionsMs)).toFixed(1)}x\n`)

// --- 2. event loop under the async binding -----------------------------------

// Identical work both ways: a full scan of every session in every project.

let stop = watchLoop()
let start = performance.now()
await native.scanAll()
const asyncMs = performance.now() - start
const asyncLag = stop()

// --- 3. event loop under the sync binding ------------------------------------

stop = watchLoop()
start = performance.now()
native.scanAllBlocking()
const syncMs = performance.now() - start
// The watcher is a setInterval, and a blocked thread runs no timers. Yield
// once so the pending tick fires and the stall it accumulated is recorded —
// stopping immediately would report a stall of zero.
await new Promise((resolve) => setTimeout(resolve, 50))
const syncLag = stop()

console.log('事件循环（两边是完全相同的全量扫描）')
console.log(
    `  async  AsyncTask    ${asyncMs.toFixed(0).padStart(5)} ms   最大卡顿 ${asyncLag.toFixed(1).padStart(7)} ms`
)
console.log(
    `  sync   blocking     ${syncMs.toFixed(0).padStart(5)} ms   最大卡顿 ${syncLag.toFixed(1).padStart(7)} ms`
)
console.log(`\n  → 同一份 Rust，同样快；差别全在绑定方式`)
