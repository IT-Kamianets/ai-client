# Agent Guide: ai-client

`ai-client` is the client side of the agent API in the IT Kamianets AI Framework (AI ITKP): what apps use
to drive an agent. Plain TypeScript, no framework, no Node-only APIs in `src/` (it runs in browsers).

Status: 0.1.1 (adds `models()`), for `ai-api-schema` 0.2. Moved out of `ai-constructor-app` (its `feature/agent`) so the
Agent App, the server app, wawCode, openUnity and Electron share one client.

## Source map

| File | What it holds |
|---|---|
| `src/client.ts` | `AgentClient` (every endpoint), `AgentApiError`, `describeError`, `normalizeUrl`, `Connection`. |
| `src/sse.ts` | `SseParser`, `readSse`. |
| `src/validate.ts` | Cheap schema checks read from `ai-api-schema` (event types, required fields, version). |
| `src/transcript.ts` | The chat transcript model: pure functions from messages and events to items. |
| `test/*.test.ts` | Node 24 runs them as TypeScript; `live.test.ts` drives a real `ai-core` agent. |

## Rules

- Follow the schema: change `ai-api-schema` first, then `ai-core`, then this client.
- No Angular, React or Node-only imports in `src/`; framework parts go to `ai-ngx` (Angular) or similar.
- The token is sent only to the agent; never log it or store it here (storage is the app's job).
- Keep the bundle small: no validator dependency (the agent validates its own output).

## Commands and releases

- `npm test` builds `src/` to `dist/` and runs `node --test` on `test/**/*.test.ts`. CI runs it on every push.
- Published to npm as `@wawjs/ai-client` when the owner asks for a release; no tags or GitHub releases.

## Writing and commits

- Never use the em dash in any text: code, comments, docs or commit messages.
- Commit messages carry no Co-Authored-By or other AI attribution.
