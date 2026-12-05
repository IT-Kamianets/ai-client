import type {
	AgentInfo,
	Approval,
	CreateProjectRequest,
	CreateSessionRequest,
	ErrorCode,
	ErrorResponse,
	Event,
	ModelList,
	Project,
	ProjectList,
	SendMessageRequest,
	Session,
	SessionList,
	UpdateProjectRequest,
	UpdateSessionRequest,
} from '@wawjs/ai-api-schema';
import { readSse } from './sse.js';
import { checkEvent, checkResponse, ContractError } from './validate.js';

/**
 * Where the agent listens and how to authorize. url is a full http(s) address, or a path on this
 * site (such as /agents/my-agent behind the server's nginx). token is the agent's bearer token, or a
 * function that returns one for each request (for tokens that expire); empty sends no header.
 */
export interface Connection {
	url: string;
	token?: string | (() => string | Promise<string>);
}

/** An HTTP error answer of the agent, with the ErrorResponse code when it sent one. */
export class AgentApiError extends Error {
	override readonly name = 'AgentApiError';
	constructor(
		readonly status: number,
		readonly code: ErrorCode | 'network',
		message: string,
	) {
		super(message);
	}
}

/** Turns anything the client throws into one line for the user. */
export function describeError(error: unknown): string {
	if (error instanceof AgentApiError || error instanceof ContractError) return error.message;
	if (error instanceof Error) return error.message;
	return String(error);
}

/** Removes trailing slashes and checks that the URL is http(s) or a path on this site. */
export function normalizeUrl(url: string): string {
	const trimmed = url.trim().replace(/\/+$/, '');
	if (/^\/(?!\/)/.test(url.trim())) return trimmed;
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		throw new AgentApiError(
			0,
			'bad_request',
			'Enter a full address, such as http://127.0.0.1:53011.',
		);
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
		throw new AgentApiError(
			0,
			'bad_request',
			'The address must start with http:// or https://.',
		);
	}
	return trimmed;
}

/**
 * A typed client of the agent HTTP API (ai-api-schema). Pure TypeScript with an injectable fetch,
 * so it runs in the browser, in Capacitor and Electron, and in tests.
 */
export class AgentClient {
	readonly url: string;

	constructor(
		connection: Connection,
		private readonly fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args),
	) {
		this.url = normalizeUrl(connection.url);
		this.token = typeof connection.token === 'string' ? connection.token.trim() : connection.token;
	}

	private readonly token: Connection['token'];

	/** GET /v1/info: what the agent is. The first call an app makes. */
	info(signal?: AbortSignal): Promise<AgentInfo> {
		return this.json<AgentInfo>('GET', '/v1/info', undefined, signal);
	}

	/**
	 * GET /v1/models: the models a new session may ask for (pass one as createSession's model). Null
	 * when the agent is older and has no such endpoint: offer only AgentInfo.model then.
	 */
	async models(signal?: AbortSignal): Promise<ModelList | null> {
		try {
			return await this.json<ModelList>('GET', '/v1/models', undefined, signal);
		} catch (error) {
			if (error instanceof AgentApiError && error.status === 404) return null;
			throw error;
		}
	}

	/** GET /v1/sessions: the saved sessions, without their messages. */
	listSessions(signal?: AbortSignal): Promise<SessionList> {
		return this.json<SessionList>('GET', '/v1/sessions', undefined, signal);
	}

	/** POST /v1/sessions: a new session. */
	createSession(body: CreateSessionRequest = {}, signal?: AbortSignal): Promise<Session> {
		return this.json<Session>('POST', '/v1/sessions', body, signal);
	}

	/** GET /v1/sessions/{id}: one session with its messages. */
	getSession(id: string, signal?: AbortSignal): Promise<Session> {
		return this.json<Session>(
			'GET',
			`/v1/sessions/${encodeURIComponent(id)}`,
			undefined,
			signal,
		);
	}

	/** PATCH /v1/sessions/{id}: renames a session or moves it; projectId null takes it out of its project. */
	updateSession(id: string, changes: UpdateSessionRequest, signal?: AbortSignal): Promise<Session> {
		return this.json<Session>('PATCH', `/v1/sessions/${encodeURIComponent(id)}`, changes, signal);
	}

	/** DELETE /v1/sessions/{id}. */
	async deleteSession(id: string, signal?: AbortSignal): Promise<void> {
		await this.request('DELETE', `/v1/sessions/${encodeURIComponent(id)}`, undefined, signal);
	}

	/** GET /v1/projects: the agent's projects with their session counts. */
	listProjects(signal?: AbortSignal): Promise<ProjectList> {
		return this.json<ProjectList>('GET', '/v1/projects', undefined, signal);
	}

	/** POST /v1/projects. */
	createProject(body: CreateProjectRequest, signal?: AbortSignal): Promise<Project> {
		return this.json<Project>('POST', '/v1/projects', body, signal);
	}

	/** GET /v1/projects/{id}. */
	getProject(id: string, signal?: AbortSignal): Promise<Project> {
		return this.json<Project>('GET', `/v1/projects/${encodeURIComponent(id)}`, undefined, signal);
	}

	/** PATCH /v1/projects/{id}: a new name or folder. */
	updateProject(id: string, changes: UpdateProjectRequest, signal?: AbortSignal): Promise<Project> {
		return this.json<Project>('PATCH', `/v1/projects/${encodeURIComponent(id)}`, changes, signal);
	}

	/** DELETE /v1/projects/{id}: its sessions stay, in no project. */
	async deleteProject(id: string, signal?: AbortSignal): Promise<void> {
		await this.request('DELETE', `/v1/projects/${encodeURIComponent(id)}`, undefined, signal);
	}

	/**
	 * POST /v1/sessions/{id}/messages: sends a message and yields the turn's events as they stream
	 * in, each checked against the schema. Aborting the signal closes the stream; to stop the turn on
	 * the agent as well, call cancel().
	 */
	async *sendMessage(id: string, text: string, signal?: AbortSignal): AsyncGenerator<Event> {
		const body: SendMessageRequest = { text };
		const response = await this.request(
			'POST',
			`/v1/sessions/${encodeURIComponent(id)}/messages`,
			body,
			signal,
			'text/event-stream',
		);
		if (!response.body) throw new ContractError('The agent answered without a stream.');
		for await (const data of readSse(response.body, signal)) {
			let parsed: unknown;
			try {
				parsed = JSON.parse(data);
			} catch {
				throw new ContractError('The agent sent an event that is not JSON.');
			}
			const event = checkEvent(parsed);
			yield event;
			if (event.type === 'done') return;
		}
	}

	/** POST /v1/sessions/{id}/approvals: the user's answer to an approval_request. */
	async approve(id: string, approval: Approval, signal?: AbortSignal): Promise<void> {
		await this.request(
			'POST',
			`/v1/sessions/${encodeURIComponent(id)}/approvals`,
			approval,
			signal,
		);
	}

	/** POST /v1/sessions/{id}/cancel: stops the running turn. */
	async cancel(id: string, signal?: AbortSignal): Promise<void> {
		await this.request(
			'POST',
			`/v1/sessions/${encodeURIComponent(id)}/cancel`,
			undefined,
			signal,
		);
	}

	private async json<T>(
		method: string,
		path: string,
		body?: unknown,
		signal?: AbortSignal,
	): Promise<T> {
		const response = await this.request(method, path, body, signal);
		let parsed: unknown;
		try {
			parsed = await response.json();
		} catch {
			throw new ContractError('The agent answered with something other than JSON.');
		}
		return checkResponse<T>(parsed);
	}

	private async request(
		method: string,
		path: string,
		body: unknown,
		signal: AbortSignal | undefined,
		accept = 'application/json',
	): Promise<Response> {
		const headers: Record<string, string> = { accept };
		const token = typeof this.token === 'function' ? (await this.token()).trim() : this.token;
		if (token) headers['authorization'] = `Bearer ${token}`;
		if (body !== undefined) headers['content-type'] = 'application/json';
		let response: Response;
		try {
			response = await this.fetchImpl(this.url + path, {
				method,
				headers,
				body: body === undefined ? undefined : JSON.stringify(body),
				signal,
			});
		} catch (error) {
			if (signal?.aborted) throw error;
			throw new AgentApiError(
				0,
				'network',
				`Cannot reach the agent at ${this.url}. Check that it runs and allows this app's origin.`,
			);
		}
		if (!response.ok) throw await toApiError(response);
		return response;
	}
}

async function toApiError(response: Response): Promise<AgentApiError> {
	let message = `The agent answered ${response.status} ${response.statusText}`.trim() + '.';
	let code: ErrorCode = response.status === 401 ? 'unauthorized' : 'internal';
	try {
		const body = (await response.json()) as Partial<ErrorResponse>;
		if (body.error?.message) message = body.error.message;
		if (body.error?.code) code = body.error.code;
	} catch {
		// Not an ErrorResponse: keep the status line.
	}
	if (code === 'unauthorized')
		message = 'The agent refused the token. Copy it again from the agent.';
	return new AgentApiError(response.status, code, message);
}
