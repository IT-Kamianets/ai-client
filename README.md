# ai-client

The agent API client of the [IT Kamianets AI Framework](https://ai.itkamianets.com) (AI ITKP): talks to
any agent that serves [`ai-api-schema`](https://github.com/IT-Kamianets/ai-api-schema) (every agent
built on `ai-core`, started with `--serve`). Plain TypeScript with no framework, for browsers, Electron and
Node.js. Layer **Integrations** (client side).

> Status: **0.1.0**. Every endpoint of `ai-api-schema` 0.2, the SSE event stream, schema checks and the chat
> transcript model. Tested against fakes and against a real `ai-core` agent.

Angular components on top of it come from [`@wawjs/ai-ngx`](https://github.com/IT-Kamianets/ai-ngx).

## Install

```bash
npm install @wawjs/ai-client
```

## Use

```ts
import { AgentClient, applyEvent, emptyTranscript } from '@wawjs/ai-client';

const agent = new AgentClient({ url: 'http://127.0.0.1:53011', token: '<the agent token>' });
const info = await agent.info(); // name, model, tools

const project = await agent.createProject({ name: 'Space game' });
const session = await agent.createSession({ projectId: project.id });

let transcript = emptyTranscript;
for await (const event of agent.sendMessage(session.id, 'Add a red cube')) {
	transcript = applyEvent(transcript, event); // what the chat screen shows
	if (event.type === 'approval_request') await agent.approve(session.id, { callId: event.callId, approved: true });
}
```

| API | What it does |
|---|---|
| `new AgentClient({ url, token }, fetch?)` | `url`: a full http(s) address, or a path on this site such as `/agents/my-agent` behind the server's nginx. `token`: a string, a function returning one per request, or nothing. |
| `info()` | `GET /v1/info`. |
| `models()` | `GET /v1/models`: the models a new session may ask for; `null` from an agent without it. |
| `listSessions()`, `createSession({ title?, projectId? })`, `getSession(id)`, `updateSession(id, { title?, projectId? })`, `deleteSession(id)` | Sessions. `projectId: null` takes a session out of its project. |
| `listProjects()`, `createProject({ name, folder? })`, `getProject(id)`, `updateProject(id, { name?, folder? })`, `deleteProject(id)` | Projects (kept by the agent). |
| `sendMessage(id, text, signal?)` | Streams the turn's events, each checked against the schema. Aborting closes the stream; `cancel(id)` stops the turn on the agent. |
| `approve(id, { callId, approved, remember?, reason? })`, `cancel(id)` | Answer an approval request; stop a turn. |
| `AgentApiError` (`status`, `code`), `ContractError`, `describeError(e)` | Errors: HTTP answers with their `ai-api-schema` code (`network` when the agent cannot be reached); answers that break the contract. |
| `fromSession`, `applyEvent`, `addUserMessage`, `addError`, `setApproval`, `compactInput` | The transcript model: pure functions from saved messages and streamed events to chat items (user, text, tool with approval and result, error, stop). |
| `SseParser`, `readSse` | The SSE reader (EventSource cannot POST or send headers). |

The client refuses an agent whose schema version is not compatible (`isCompatible`).

## Development

`npm test` builds and runs the tests (TypeScript run by Node 24 directly), including one against a real
`ai-core` agent with a scripted model.

## License

MIT
