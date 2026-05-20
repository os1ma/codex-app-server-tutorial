# codex app-server getting started

## Setup

Use Node.js 24 or newer and install the Codex CLI.

```sh
node --version
codex --version
```

Run the sample:

```sh
npm run getting-started
```

`src/getting_started.ts` starts `codex app-server`, opens a thread, and sends a
sample prompt.

Run the web check app:

```sh
npm run web
```

Open http://localhost:3000, click `スレッド開始`, then send a prompt. The page
shows the JSON messages sent to and received from `codex app-server`.
