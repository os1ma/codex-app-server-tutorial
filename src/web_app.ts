import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createServer, type ServerResponse } from 'node:http'
import readline from 'node:readline'

type JsonObject = Record<string, unknown>

const port = Number(process.env.PORT ?? 3000)
const host = process.env.HOST ?? '127.0.0.1'

let codexProc: ChildProcessWithoutNullStreams | null = null
let nextId = 1
let currentThreadId: string | null = null
const clients = new Set<ServerResponse>()

const sendEvent = (event: string, data: unknown) => {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
  for (const client of clients) {
    client.write(payload)
  }
}

const sendToCodex = (message: JsonObject) => {
  if (!codexProc) {
    throw new Error('codex app-server is not running')
  }

  codexProc.stdin.write(`${JSON.stringify(message)}\n`)
  sendEvent('client-message', message)
}

const ensureCodex = () => {
  if (codexProc) {
    return
  }

  codexProc = spawn('codex', ['app-server'], {
    stdio: ['pipe', 'pipe', 'pipe']
  })

  const stdout = readline.createInterface({ input: codexProc.stdout })
  stdout.on('line', (line) => {
    try {
      const message = JSON.parse(line) as JsonObject
      sendEvent('server-message', message)

      const threadId = getThreadId(message)
      if (threadId) {
        currentThreadId = threadId
        sendEvent('thread-ready', { threadId })
      }
    } catch (error) {
      sendEvent('server-error', {
        message: error instanceof Error ? error.message : String(error),
        line
      })
    }
  })

  const stderr = readline.createInterface({ input: codexProc.stderr })
  stderr.on('line', (line) => {
    sendEvent('server-stderr', { line })
  })

  codexProc.on('exit', (code, signal) => {
    sendEvent('server-exit', { code, signal })
    codexProc = null
    currentThreadId = null
  })

  sendToCodex({
    method: 'initialize',
    id: nextId++,
    params: {
      clientInfo: {
        name: 'codex_app_server_web_check',
        title: 'Codex App Server Web Check',
        version: '0.1.0'
      }
    }
  })
  sendToCodex({ method: 'initialized', params: {} })
}

const getThreadId = (message: JsonObject) => {
  const result = message.result
  if (!isRecord(result)) {
    return null
  }

  const thread = result.thread
  if (!isRecord(thread)) {
    return null
  }

  return typeof thread.id === 'string' ? thread.id : null
}

const isRecord = (value: unknown): value is JsonObject => {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const readRequestBody = async (req: NodeJS.ReadableStream) => {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  return Buffer.concat(chunks).toString('utf8')
}

const sendJson = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)

  try {
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(indexHtml)
      return
    }

    if (req.method === 'GET' && url.pathname === '/events') {
      res.writeHead(200, {
        'cache-control': 'no-cache',
        connection: 'keep-alive',
        'content-type': 'text/event-stream'
      })
      res.write('event: ready\ndata: {}\n\n')
      clients.add(res)
      req.on('close', () => {
        clients.delete(res)
      })
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/start') {
      ensureCodex()
      currentThreadId = null
      sendToCodex({
        method: 'thread/start',
        id: nextId++,
        params: { model: 'gpt-5.4' }
      })
      sendJson(res, 202, { ok: true })
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/turn') {
      ensureCodex()
      if (!currentThreadId) {
        sendJson(res, 409, { ok: false, error: 'Thread is not ready yet.' })
        return
      }

      const body = JSON.parse(await readRequestBody(req)) as { text?: unknown }
      const text = typeof body.text === 'string' ? body.text.trim() : ''
      if (!text) {
        sendJson(res, 400, { ok: false, error: 'Prompt text is required.' })
        return
      }

      sendToCodex({
        method: 'turn/start',
        id: nextId++,
        params: {
          threadId: currentThreadId,
          input: [{ type: 'text', text }]
        }
      })
      sendJson(res, 202, { ok: true, threadId: currentThreadId })
      return
    }

    sendJson(res, 404, { ok: false, error: 'Not found' })
  } catch (error) {
    sendJson(res, 500, {
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    })
  }
})

server.on('error', (error) => {
  console.error(error)
  process.exitCode = 1
})

server.listen(port, host, () => {
  console.log(`Codex app-server web check: http://${host}:${port}`)
})

const indexHtml = String.raw`<!doctype html>
<html lang="ja">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Codex App Server Web Check</title>
    <style>
      :root {
        color-scheme: light;
        --bg: #f6f7f9;
        --panel: #ffffff;
        --ink: #1d2430;
        --muted: #657184;
        --line: #d8dee8;
        --accent: #157f76;
        --accent-strong: #0f5f58;
        --danger: #b42318;
        font-family:
          Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont,
          "Segoe UI", sans-serif;
      }

      * {
        box-sizing: border-box;
      }

      body {
        margin: 0;
        background: var(--bg);
        color: var(--ink);
      }

      main {
        display: grid;
        grid-template-columns: minmax(320px, 420px) minmax(0, 1fr);
        gap: 20px;
        min-height: 100vh;
        padding: 24px;
      }

      section {
        background: var(--panel);
        border: 1px solid var(--line);
        border-radius: 8px;
        min-width: 0;
      }

      .controls {
        display: flex;
        flex-direction: column;
        gap: 16px;
        padding: 20px;
      }

      h1 {
        margin: 0;
        font-size: 22px;
        line-height: 1.2;
      }

      .status {
        border: 1px solid var(--line);
        border-radius: 6px;
        color: var(--muted);
        min-height: 42px;
        padding: 10px 12px;
        overflow-wrap: anywhere;
      }

      label {
        display: grid;
        gap: 8px;
        color: var(--muted);
        font-size: 14px;
      }

      textarea {
        width: 100%;
        min-height: 170px;
        resize: vertical;
        border: 1px solid var(--line);
        border-radius: 6px;
        padding: 12px;
        color: var(--ink);
        font: inherit;
        line-height: 1.45;
      }

      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
      }

      button {
        border: 0;
        border-radius: 6px;
        background: var(--accent);
        color: #fff;
        cursor: pointer;
        font: inherit;
        font-weight: 650;
        min-height: 40px;
        padding: 0 14px;
      }

      button:hover {
        background: var(--accent-strong);
      }

      button:disabled {
        cursor: not-allowed;
        opacity: 0.55;
      }

      .secondary {
        background: #314154;
      }

      .secondary:hover {
        background: #233244;
      }

      .log {
        display: grid;
        grid-template-rows: auto 1fr;
        overflow: hidden;
      }

      .log-header {
        align-items: center;
        border-bottom: 1px solid var(--line);
        display: flex;
        justify-content: space-between;
        min-height: 58px;
        padding: 0 16px;
      }

      .log-title {
        font-size: 15px;
        font-weight: 700;
      }

      pre {
        margin: 0;
        overflow: auto;
        padding: 16px;
        white-space: pre-wrap;
        word-break: break-word;
        font:
          13px/1.45 ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas,
          "Liberation Mono", monospace;
      }

      .error {
        color: var(--danger);
      }

      @media (max-width: 840px) {
        main {
          grid-template-columns: 1fr;
          padding: 14px;
        }
      }
    </style>
  </head>
  <body>
    <main>
      <section class="controls">
        <h1>Codex App Server Web Check</h1>
        <div id="status" class="status">未接続</div>
        <div class="actions">
          <button id="start">スレッド開始</button>
          <button id="sample" class="secondary">サンプル入力</button>
        </div>
        <label>
          プロンプト
          <textarea id="prompt">Summarize this repo.</textarea>
        </label>
        <button id="send" disabled>送信</button>
      </section>

      <section class="log">
        <div class="log-header">
          <div class="log-title">app-server events</div>
          <button id="clear" class="secondary">クリア</button>
        </div>
        <pre id="log"></pre>
      </section>
    </main>

    <script>
      const statusEl = document.querySelector('#status')
      const logEl = document.querySelector('#log')
      const promptEl = document.querySelector('#prompt')
      const startButton = document.querySelector('#start')
      const sendButton = document.querySelector('#send')
      const sampleButton = document.querySelector('#sample')
      const clearButton = document.querySelector('#clear')

      let threadId = null

      const setStatus = (message, isError = false) => {
        statusEl.textContent = message
        statusEl.classList.toggle('error', isError)
      }

      const appendLog = (label, payload) => {
        const text =
          typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2)
        logEl.textContent +=
          '[' + new Date().toLocaleTimeString() + '] ' + label + '\n' + text + '\n\n'
        logEl.scrollTop = logEl.scrollHeight
      }

      const postJson = async (path, body = {}) => {
        const response = await fetch(path, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body)
        })
        const payload = await response.json()
        if (!response.ok) {
          throw new Error(payload.error || response.statusText)
        }
        return payload
      }

      const events = new EventSource('/events')
      events.addEventListener('ready', () => setStatus('ブラウザは接続済み'))
      events.addEventListener('thread-ready', (event) => {
        const payload = JSON.parse(event.data)
        threadId = payload.threadId
        sendButton.disabled = false
        setStatus('Thread ready: ' + threadId)
      })

      for (const name of [
        'client-message',
        'server-message',
        'server-stderr',
        'server-error',
        'server-exit'
      ]) {
        events.addEventListener(name, (event) => {
          appendLog(name, JSON.parse(event.data))
        })
      }

      events.onerror = () => {
        setStatus('イベント接続が切断されました', true)
      }

      startButton.addEventListener('click', async () => {
        startButton.disabled = true
        sendButton.disabled = true
        threadId = null
        setStatus('app-server 起動中')
        try {
          await postJson('/api/start')
          setStatus('スレッド作成待ち')
        } catch (error) {
          setStatus(error.message, true)
        } finally {
          startButton.disabled = false
        }
      })

      sendButton.addEventListener('click', async () => {
        sendButton.disabled = true
        setStatus('送信中: ' + threadId)
        try {
          await postJson('/api/turn', { text: promptEl.value })
          setStatus('送信済み: ' + threadId)
        } catch (error) {
          setStatus(error.message, true)
        } finally {
          sendButton.disabled = !threadId
        }
      })

      sampleButton.addEventListener('click', () => {
        promptEl.value = 'Summarize this repo.'
      })

      clearButton.addEventListener('click', () => {
        logEl.textContent = ''
      })
    </script>
  </body>
</html>`
