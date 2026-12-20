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
- Published to npm only from the release pull request (see "Pull requests and releases").

## Pull requests and releases (agents open them)

Follow `CONTRIBUTING.md`. The owner reviews and merges; agents never merge a pull request, never merge the release
pull request and never tag, publish or create a GitHub release by hand. Published to npm as `@wawjs/ai-client` only
from the release pull request (Changesets, npm trusted publishing over OIDC with provenance).

1. `git switch master && git pull`, then `git switch -c <type>/<topic>` (`fix/`, `feat/`, `docs/`, `chore/`).
2. Make the change with its tests and docs; run `npm test`.
3. Write the changeset by hand as `.changeset/<topic>.md` (`'@wawjs/ai-client': patch|minor` and one or two sentences for
   app developers). `src/`, `package.json`, `README.md`, `AI.md`, `BREAKING.md` and `LICENSE` ship; a change to them needs a changeset, or an empty
   one (`npx changeset --empty`) when it ships nothing for users. CI, tests and repository docs need none.
4. Commit in conventional style with a plain message, push the branch, and open the pull request with
   `gh pr create --base master` and a body that follows `.github/PULL_REQUEST_TEMPLATE.md`. Request a Copilot review.
5. Watch CI and fix failures on the branch. The Changeset job fails when shipped files changed without a
   changeset; the Preview job publishes a pkg.pr.new build (never commit its URL).
6. After the owner merges, the Release workflow opens or updates "chore(release): publish". Check its version bump
   and `CHANGELOG.md` entry and tell the owner; merging it releases. `CHANGELOG.md` is written by Changesets, never by hand.
7. Our own `@wawjs/*` packages are `dependencies` at exact versions (owner decision 2026-12-20): never `^`, `~` or `||`, and `.npmrc` has `save-exact=true`. Raise one with `npm install @wawjs/<package>@<version>` in a pull request, after npm serves that version; framework
   libraries are `peerDependencies` with a bounded caret range, never `>=`.

## Writing and commits

- Never use the em dash in any text: code, comments, docs or commit messages.
- Commit messages carry no Co-Authored-By or other AI attribution.
