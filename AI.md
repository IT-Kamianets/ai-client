# AI usage guide for @wawjs/ai-client

Context for Codex, Claude Code, Cursor and other coding agents in a project that depends on `@wawjs/ai-client`.

## What it is

The client of the agent HTTP API of the IT Kamianets AI Framework (`@wawjs/ai-api-schema`). Plain TypeScript, no
framework and no Node-only API, so it runs in browsers, Electron, Capacitor and Node.js 24. Any agent built on
`@wawjs/ai-core` and started with `--serve` can be driven with it.

## Agent instructions

Copy these notes into the project's `AGENTS.md` or `CLAUDE.md`:

```md
- This project talks to AI ITKP agents with `@wawjs/ai-client`. Import everything from `@wawjs/ai-client`.
- Connect with `new AgentClient({ url, token })`. `url` is a full http(s) address or a path on this site
  (`/agents/<name>` behind the host's nginx); `token` is a string or a function returning one per request. Call
  `info()` first.
- Send a message with `for await (const event of agent.sendMessage(sessionId, text, signal)) { ... }`. Aborting
  the signal closes the stream; `cancel(sessionId)` stops the turn on the agent.
- Build the chat screen with the transcript functions (`emptyTranscript`, `fromSession`, `addUserMessage`,
  `applyEvent`, `setApproval`, `addError`). They are pure: keep the returned value as state, never mutate it.
- When an event is `approval_request`, show it to the user and answer with `approve(sessionId, { callId,
  approved, remember?, reason? })`. Never approve on the user's behalf.
- Show errors with `describeError(error)`. HTTP answers throw `AgentApiError` (`status`, `code`, `code` is
  `network` when the agent cannot be reached); answers that break the schema throw `ContractError`.
- Never log the token or store it in the package; where it is kept is the app's job.
```

## Public API

- `AgentClient`: `info`, `models` (null from an agent without `/v1/models`), `listSessions`, `createSession`,
  `getSession`, `updateSession`, `deleteSession`, `listProjects`, `createProject`, `getProject`, `updateProject`,
  `deleteProject`, `sendMessage` (async iterator of checked events), `approve`, `cancel`.
- `Connection`, `normalizeUrl`, `AgentApiError`, `describeError`.
- `SseParser`, `readSse`: the SSE reader (`EventSource` cannot POST or send headers).
- `checkEvent`, `checkResponse`, `checkSchemaVersion`, `ContractError`, `EVENT_TYPES`: cheap schema checks.
- Transcript model: `Transcript`, `Item`, `emptyTranscript`, `fromSession`, `addUserMessage`, `addError`,
  `applyEvent`, `setApproval`, `compactInput`.
- Types of `@wawjs/ai-api-schema` are re-exported, with `SCHEMA_VERSION` and `isCompatible`.

## Traps

- The client refuses an agent whose schema version is not compatible; a `ContractError` on the first call usually
  means the agent and the client are on different schema majors.
- `updateSession(id, { projectId: null })` takes a session out of its project; leaving `projectId` out keeps it.
- `fetch` is injectable (the second constructor argument) for tests; do not mock the global one.
- There is no validator dependency: the agent validates its own output, the client only checks event types,
  required fields and the version.

## Boundaries

- Angular components on top of it are in `@wawjs/ai-ngx`.
- Agents, tools and the schema are `@wawjs/ai-core`, `@wawjs/ai-workspace` and `@wawjs/ai-api-schema`.
