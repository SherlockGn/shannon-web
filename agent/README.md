# The remote agent

One program that speaks the Share My File dialect (`/api/text`, `/api/files`,
`/api/glob`, `/api/grep`, `/api/exec`, `/api/jobs`), so the remote plugin can
drive a machine that has no public address. The behaviour is Share My File's,
probed and written down in [`docs/remote-agent.md`](../docs/remote-agent.md).

## The exe (`.NET Framework 4`)

`exe/Agent.cs` is the whole implementation: one file, no third-party
dependencies, C# 5 (the compiler that ships with Windows supports nothing
newer).

```
agent.exe --server [--host <addr>] [--port <n>]     # serve
agent.exe <shannon web address>                    # dial out
agent.exe --version
agent.exe --help
```

- `--host` defaults to `0.0.0.0`, `--port` to `9100`.
- Binding `127.0.0.1` needs no admin rights; any other address needs a URL
  ACL, so run it elevated (or `netsh http add urlacl url=http://+:9100/ user=<user>`).
- Commands run in Git Bash, which has to be installed.

The plugin's `server_url` is then either

| value | what happens |
|---|---|
| `http://<machine>:9100` | the plugin talks to the exe directly |
| `http://<machine>:9100/browser` | the plugin asks the browser on that machine to trigger the exe (no admin rights, no onegate password) |
| the agent ID `agent.exe` prints | the plugin asks Shannon, which asks the agent that dialled in |

Both serve the same routes: `/api/*` and `/browser/api/*`.

### Dialling out

`agent.exe http://<shannon machine>:5177` keeps the stream to Shannon open and
runs what comes over it, so the machine needs no address of its own. The id it
prints is what the plugin's `server_url` holds.

### Building it

CI compiles it (`dist/agent/agent-x86.exe` and `dist/agent/agent-x64.exe`); the
same two commands work on any Windows with .NET 4:

```powershell
$csc32 = "$env:SystemRoot\Microsoft.NET\Framework\v4.0.30319\csc.exe"
$csc64 = "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $csc32 /nologo /target:exe /platform:x86 /optimize+ /out:agent-x86.exe agent\exe\Agent.cs
& $csc64 /nologo /target:exe /platform:x64 /optimize+ /out:agent-x64.exe agent\exe\Agent.cs
```

`Agent.cs` is UTF-8 with a BOM: without it the old compiler reads the file as
ANSI and the comments go wrong.

## Not written yet

- The PowerShell, node and python implementations.
