# The scanner as a Node native addon

`scan.rs`, compiled with [napi-rs](https://napi.rs/) into a `.node` module that
Electron's main process can `require` directly. No subprocess, no stdio
protocol, no sidecar to leak.

The Rust sources are shared with the Tauri shell by `#[path]` rather than
copied, so there is one implementation. When the Tauri shell goes away,
`scan.rs`, `model.rs` and `error.rs` should simply move here.

```bash
npm install
npm run build     # napi build --platform --release
npm run bench
```

## Does it keep Rust's speed inside Node?

Yes — measured against the real ~727 MB corpus on an 8-core machine.

### rayon still fans out across cores

```
RAYON_NUM_THREADS=1   263 ms
RAYON_NUM_THREADS=2   181 ms
RAYON_NUM_THREADS=4   151 ms
RAYON_NUM_THREADS=8   141 ms      1.87x from 1 → 8
```

A native addon is native code. rayon spawns its own OS threads and Node's
single-threadedness has no bearing on them. Scaling is sub-linear because a
good part of the work is reading 137 MB and serializing the result — the
parallel part is real, it just isn't the whole job.

### Versus the pure-JS scanner

```
Rust addon   153 ms
pure Node   1281 ms       8.1x
```

Warm page cache, same work. (A cold run that also walks the directory tree for
sizes measured 14x; 8x is the conservative steady-state number.)

## The one way to throw it all away

How you bind it decides whether the UI freezes. Same Rust, same work, both
measured here:

| binding                    | work   | worst event-loop stall |
| -------------------------- | ------ | ---------------------- |
| `scanAll()` — `AsyncTask`  | 161 ms | **17 ms**              |
| `scanAllBlocking()` — sync | 150 ms | **148.5 ms**           |

A synchronous binding runs on the JS thread, so the renderer is frozen for the
entire scan no matter how fast the Rust is. `AsyncTask` hands the work to a
libuv worker and resolves a Promise; rayon then fans out again from inside that
worker. Both threads layers compose — you get the pool _and_ a free event loop.

`scanAllBlocking` is exported **only** so this table can exist. Don't call it.

## API

```js
const native = require('shannon-native')

const projects = JSON.parse(await native.listProjects())
const sessions = JSON.parse(await native.listSessions(projects[0].id))
```

Results cross as a JSON string: one allocation and one `JSON.parse`, against
duplicating every field of `model.rs` in a second `#[napi(object)]` shape. The
parse is not what costs — the scan is.

## Gotcha

napi generates a **CommonJS** `index.js`, so this package must not declare
`"type": "module"`. With it set, `require('fs')` inside the generated file dies
with "require is not defined in ES module scope".
