import { describe, it } from 'node:test';
import { expect } from './expect.js';
import { AgentApiError, AgentClient, normalizeUrl } from '../dist/index.js';
import { ContractError } from '../dist/index.js';

interface Call {
	url: string;
	init: RequestInit;
}

const info = {
	schemaVersion: '0.2',
	agent: { name: 'my-agent', version: '0.1.0' },
	model: 'qwen3:8b',
	tools: [],
};

function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' },
	});
}

function sse(events: unknown[]): Response {
	const text = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');
	return new Response(text, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function fakeFetch(...responses: Response[]) {
	const calls: Call[] = [];
	const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
		calls.push({ url: String(input), init: init ?? {} });
		const next = responses.shift();
		if (!next) throw new TypeError('Failed to fetch');
		return next;
	}) as typeof fetch;
	return { calls, impl };
}

const base = (id: string, seq: number) => ({ schemaVersion: '0.2', sessionId: id, seq });

describe('AgentClient', () => {
	it('sends the bearer token and reads GET /v1/info', async () => {
		const { calls, impl } = fakeFetch(json(info));
		const client = new AgentClient({ url: 'http://127.0.0.1:5000/', token: ' secret ' }, impl);
		expect(await client.info()).toEqual(info);
		expect(calls[0].url).toBe('http://127.0.0.1:5000/v1/info');
		expect(calls[0].init.method).toBe('GET');
		expect((calls[0].init.headers as Record<string, string>)['authorization']).toBe(
			'Bearer secret',
		);
	});

	it('lists the models, and null from an agent without GET /v1/models', async () => {
		const list = { schemaVersion: '0.2', provider: 'ollama', default: 'auto', models: [{ id: 'auto' }, { id: 'gemma3:4b', sizeBytes: 3 }] };
		const ok = fakeFetch(json(list));
		expect(await new AgentClient({ url: 'http://h:1', token: 't' }, ok.impl).models()).toEqual(list);
		expect(ok.calls[0].url).toBe('http://h:1/v1/models');
		const old = fakeFetch(json({ schemaVersion: '0.2', error: { code: 'not_found', message: 'No route' } }, 404));
		expect(await new AgentClient({ url: 'http://h:1', token: 't' }, old.impl).models()).toBe(null);
	});

	it('refuses an agent with an incompatible schema version', async () => {
		const { impl } = fakeFetch(json({ ...info, schemaVersion: '0.3' }));
		const client = new AgentClient({ url: 'http://127.0.0.1:5000', token: 't' }, impl);
		await expect(client.info()).rejects.toThrow(ContractError);
	});

	it('posts JSON bodies to sessions, approvals and cancel', async () => {
		const session = {
			schemaVersion: '0.2',
			id: 's 1',
			agent: 'a',
			model: 'm',
			createdAt: '',
			updatedAt: '',
			messages: [],
		};
		const { calls, impl } = fakeFetch(
			json(session, 201),
			new Response(null, { status: 204 }),
			new Response(null, { status: 204 }),
		);
		const client = new AgentClient({ url: 'http://h:1', token: 't' }, impl);
		await client.createSession({ title: 'Red cube' });
		await client.approve('s 1', { callId: 'c_1', approved: true, remember: true });
		await client.cancel('s 1');
		expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
			'POST http://h:1/v1/sessions',
			'POST http://h:1/v1/sessions/s%201/approvals',
			'POST http://h:1/v1/sessions/s%201/cancel',
		]);
		expect(JSON.parse(calls[1].init.body as string)).toEqual({
			callId: 'c_1',
			approved: true,
			remember: true,
		});
		expect((calls[1].init.headers as Record<string, string>)['content-type']).toBe(
			'application/json',
		);
		expect(calls[2].init.body).toBeUndefined();
	});

	it('streams and checks the events of a turn', async () => {
		const events = [
			{ ...base('s1', 0), type: 'message_start', messageId: 'm1' },
			{ ...base('s1', 1), type: 'text', delta: 'Hi' },
			{
				...base('s1', 2),
				type: 'tool_call',
				callId: 'c1',
				tool: 'files.read',
				input: {},
				needsApproval: false,
			},
			{
				...base('s1', 3),
				type: 'tool_result',
				callId: 'c1',
				tool: 'files.read',
				output: 'ok',
				isError: false,
			},
			{ ...base('s1', 4), type: 'done', stopReason: 'end' },
		];
		const { calls, impl } = fakeFetch(sse(events));
		const client = new AgentClient({ url: 'http://h:1', token: 't' }, impl);
		const got = [];
		for await (const event of client.sendMessage('s1', 'hello')) got.push(event);
		expect(got).toEqual(events);
		expect(JSON.parse(calls[0].init.body as string)).toEqual({ text: 'hello' });
		expect((calls[0].init.headers as Record<string, string>)['accept']).toBe(
			'text/event-stream',
		);
	});

	it('rejects an event of an unknown type or without required fields', async () => {
		const client = (event: unknown) =>
			new AgentClient({ url: 'http://h:1', token: 't' }, fakeFetch(sse([event])).impl);
		const drain = async (c: AgentClient) => {
			for await (const _ of c.sendMessage('s1', 'x')) void _;
		};
		await expect(drain(client({ ...base('s1', 0), type: 'thinking' }))).rejects.toThrow(
			/unknown event type/,
		);
		await expect(drain(client({ ...base('s1', 0), type: 'text' }))).rejects.toThrow(
			/missing delta/,
		);
		await expect(
			drain(client({ sessionId: 's1', seq: 0, type: 'text', delta: 'a' })),
		).rejects.toThrow(/schema version/);
		await expect(
			drain(client({ ...base('s1', 0), schemaVersion: '1.0', type: 'text', delta: 'a' })),
		).rejects.toThrow(/built for 0\.2/);
	});

	it('turns an ErrorResponse into an AgentApiError with its code', async () => {
		const { impl } = fakeFetch(
			json(
				{
					schemaVersion: '0.2',
					error: { code: 'busy', message: 'Session s1 is already running a turn.' },
				},
				409,
			),
		);
		const client = new AgentClient({ url: 'http://h:1', token: 't' }, impl);
		const error = await client.getSession('s1').catch((e: unknown) => e);
		expect(error).toBeInstanceOf(AgentApiError);
		expect(error).toMatchObject({
			status: 409,
			code: 'busy',
			message: 'Session s1 is already running a turn.',
		});
	});

	it('explains a refused token and an unreachable agent', async () => {
		const unauthorized = fakeFetch(
			json({ schemaVersion: '0.2', error: { code: 'unauthorized', message: 'x' } }, 401),
		);
		await expect(
			new AgentClient({ url: 'http://h:1', token: 't' }, unauthorized.impl).info(),
		).rejects.toThrow(/refused the token/);
		const offline = fakeFetch();
		await expect(
			new AgentClient({ url: 'http://h:1', token: 't' }, offline.impl).info(),
		).rejects.toMatchObject({ code: 'network' });
	});
});

describe('normalizeUrl', () => {
	it('trims slashes and accepts http and https only', () => {
		expect(normalizeUrl(' http://127.0.0.1:53011// ')).toBe('http://127.0.0.1:53011');
		expect(() => normalizeUrl('ftp://host')).toThrow(AgentApiError);
		expect(() => normalizeUrl('127.0.0.1:53011')).toThrow(AgentApiError);
	});
});
