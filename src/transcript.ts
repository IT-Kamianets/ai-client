import type { Access, ErrorCode, Event, Session } from '@wawjs/ai-api-schema';

/**
 * The chat transcript as the screen shows it, built from saved session messages and from streamed
 * events. Pure functions, so the chat screen stays thin and the rules are tested without Angular.
 */

export type ApprovalState = 'waiting' | 'sending' | 'approved' | 'remembered' | 'denied';

export interface UserItem {
	kind: 'user';
	key: string;
	text: string;
}

export interface TextItem {
	kind: 'text';
	key: string;
	messageId: string;
	text: string;
}

export interface ToolItem {
	kind: 'tool';
	key: string;
	callId: string;
	tool: string;
	input: Record<string, unknown>;
	approval?: { summary: string; access: Access[]; state: ApprovalState };
	result?: { output: string; isError: boolean };
}

export interface ErrorItem {
	kind: 'error';
	key: string;
	code: ErrorCode | 'network' | 'contract';
	message: string;
}

/** A turn that ended other than normally: stopped, failed or out of steps. */
export interface StopItem {
	kind: 'stop';
	key: string;
	reason: 'cancelled' | 'error' | 'max_steps';
}

export type Item = UserItem | TextItem | ToolItem | ErrorItem | StopItem;

export interface Transcript {
	items: Item[];
	/** The assistant message text events currently append to. */
	messageId: string | null;
}

export const emptyTranscript: Transcript = { items: [], messageId: null };

let counter = 0;
const nextKey = (prefix: string) => `${prefix}-${++counter}`;

/** Builds the transcript of a saved session. */
export function fromSession(session: Session): Transcript {
	const items: Item[] = [];
	const tools = new Map<string, ToolItem>();
	for (const message of session.messages) {
		for (const part of message.content) {
			if (part.type === 'text') {
				if (!part.text) continue;
				items.push(
					message.role === 'user'
						? { kind: 'user', key: nextKey('u'), text: part.text }
						: {
								kind: 'text',
								key: nextKey('t'),
								messageId: message.id,
								text: part.text,
							},
				);
			} else if (part.type === 'tool_call') {
				const item: ToolItem = {
					kind: 'tool',
					key: nextKey('c'),
					callId: part.callId,
					tool: part.tool,
					input: part.input,
				};
				tools.set(part.callId, item);
				items.push(item);
			} else {
				const result = { output: part.output, isError: part.isError };
				const call = tools.get(part.callId);
				if (call) call.result = result;
				else
					items.push({
						kind: 'tool',
						key: nextKey('c'),
						callId: part.callId,
						tool: part.tool,
						input: {},
						result,
					});
			}
		}
	}
	return { items, messageId: null };
}

/** Adds the user's own message before its turn streams. */
export function addUserMessage(state: Transcript, text: string): Transcript {
	return { items: [...state.items, { kind: 'user', key: nextKey('u'), text }], messageId: null };
}

/** Adds an error the app itself hit, such as a lost connection. */
export function addError(state: Transcript, code: ErrorItem['code'], message: string): Transcript {
	return {
		...state,
		items: [...state.items, { kind: 'error', key: nextKey('e'), code, message }],
	};
}

function updateTool(
	state: Transcript,
	callId: string,
	change: (item: ToolItem) => ToolItem,
): Item[] {
	return state.items.map((item) =>
		item.kind === 'tool' && item.callId === callId ? change(item) : item,
	);
}

/** Applies one streamed event to the transcript. */
export function applyEvent(state: Transcript, event: Event): Transcript {
	switch (event.type) {
		case 'message_start':
			return { ...state, messageId: event.messageId };
		case 'text': {
			const last = state.items.at(-1);
			const messageId = state.messageId ?? 'stream';
			if (last?.kind === 'text' && last.messageId === messageId) {
				const items = state.items.slice(0, -1);
				items.push({ ...last, text: last.text + event.delta });
				return { ...state, items };
			}
			const item: TextItem = {
				kind: 'text',
				key: nextKey('t'),
				messageId,
				text: event.delta,
			};
			return { ...state, messageId, items: [...state.items, item] };
		}
		case 'tool_call': {
			const item: ToolItem = {
				kind: 'tool',
				key: nextKey('c'),
				callId: event.callId,
				tool: event.tool,
				input: event.input,
			};
			// Text after a tool call starts a new block, even within the same assistant message.
			return { items: [...state.items, item], messageId: null };
		}
		case 'approval_request': {
			const approval = {
				summary: event.summary,
				access: event.access,
				state: 'waiting' as const,
			};
			const known = state.items.some(
				(item) => item.kind === 'tool' && item.callId === event.callId,
			);
			if (!known) {
				const item: ToolItem = {
					kind: 'tool',
					key: nextKey('c'),
					callId: event.callId,
					tool: event.tool,
					input: event.input,
					approval,
				};
				return { items: [...state.items, item], messageId: null };
			}
			return {
				...state,
				items: updateTool(state, event.callId, (item) => ({ ...item, approval })),
			};
		}
		case 'tool_result':
			return {
				...state,
				items: updateTool(state, event.callId, (item) => ({
					...item,
					result: { output: event.output, isError: event.isError },
					// A result ends any approval that was still open, for example when it timed out.
					approval:
						item.approval && item.approval.state === 'waiting'
							? { ...item.approval, state: 'denied' }
							: item.approval,
				})),
			};
		case 'error':
			return addError(state, event.code, event.message);
		case 'done': {
			const items = state.items.map((item) =>
				item.kind === 'tool' && item.approval?.state === 'waiting'
					? { ...item, approval: { ...item.approval, state: 'denied' as const } }
					: item,
			);
			if (event.stopReason !== 'end') {
				items.push({ kind: 'stop', key: nextKey('s'), reason: event.stopReason });
			}
			return { items, messageId: null };
		}
	}
}

/** Sets the local state of an approval card while the answer is sent. */
export function setApproval(
	state: Transcript,
	callId: string,
	approvalState: ApprovalState,
): Transcript {
	return {
		...state,
		items: updateTool(state, callId, (item) =>
			item.approval
				? { ...item, approval: { ...item.approval, state: approvalState } }
				: item,
		),
	};
}

/** A one-line view of a tool input, for the tool call row. */
export function compactInput(input: Record<string, unknown>, max = 120): string {
	const entries = Object.entries(input);
	if (!entries.length) return '';
	const text = entries
		.map(
			([key, value]) =>
				`${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`,
		)
		.join(', ');
	return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}
