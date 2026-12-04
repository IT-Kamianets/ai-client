import { describe, it } from 'node:test';
import { expect } from './expect.js';

import {
	addUserMessage,
	applyEvent,
	compactInput,
	emptyTranscript,
	fromSession,
	setApproval,
	type Transcript,
} from '../dist/index.js';
import type { Event, Session } from '@wawjs/ai-api-schema';

const base = { schemaVersion: '0.2', sessionId: 's1' };
type Body<E> = E extends Event ? Omit<E, 'schemaVersion' | 'sessionId' | 'seq'> : never;
const run = (events: Body<Event>[], start: Transcript = emptyTranscript) =>
	events.reduce(
		(state, event, seq) => applyEvent(state, { ...base, seq, ...event } as Event),
		start,
	);

describe('transcript', () => {
	it('appends text deltas of one message into one block', () => {
		const state = run([
			{ type: 'message_start', messageId: 'm1' },
			{ type: 'text', delta: 'Hel' },
			{ type: 'text', delta: 'lo' },
		]);
		expect(state.items).toHaveLength(1);
		expect(state.items[0]).toMatchObject({ kind: 'text', text: 'Hello' });
	});

	it('starts a new block for a new message or after a tool call', () => {
		const state = run([
			{ type: 'message_start', messageId: 'm1' },
			{ type: 'text', delta: 'One' },
			{ type: 'tool_call', callId: 'c1', tool: 't', input: {}, needsApproval: false },
			{ type: 'text', delta: 'Two' },
			{ type: 'message_start', messageId: 'm2' },
			{ type: 'text', delta: 'Three' },
		]);
		expect(state.items.map((item) => item.kind)).toEqual(['text', 'tool', 'text', 'text']);
	});

	it('attaches approval and result to their tool call', () => {
		let state = run([
			{
				type: 'tool_call',
				callId: 'c1',
				tool: 'scene.delete',
				input: { name: 'Lamp' },
				needsApproval: true,
			},
			{
				type: 'approval_request',
				callId: 'c1',
				tool: 'scene.delete',
				input: { name: 'Lamp' },
				access: ['delete'],
				summary: 'Delete Lamp.',
			},
		]);
		expect(state.items[0]).toMatchObject({
			approval: { state: 'waiting', access: ['delete'] },
		});
		state = setApproval(state, 'c1', 'approved');
		state = run(
			[
				{
					type: 'tool_result',
					callId: 'c1',
					tool: 'scene.delete',
					output: 'Deleted.',
					isError: false,
				},
			],
			state,
		);
		expect(state.items).toHaveLength(1);
		expect(state.items[0]).toMatchObject({
			approval: { state: 'approved' },
			result: { output: 'Deleted.', isError: false },
		});
	});

	it('closes open approvals and notes an abnormal stop at done', () => {
		const state = run([
			{
				type: 'approval_request',
				callId: 'c1',
				tool: 't',
				input: {},
				access: ['write'],
				summary: 's',
			},
			{ type: 'done', stopReason: 'cancelled' },
		]);
		expect(state.items[0]).toMatchObject({ kind: 'tool', approval: { state: 'denied' } });
		expect(state.items[1]).toMatchObject({ kind: 'stop', reason: 'cancelled' });
		expect(run([{ type: 'done', stopReason: 'end' }]).items).toEqual([]);
	});

	it('shows error events', () => {
		const state = run([{ type: 'error', code: 'provider_error', message: 'No answer.' }]);
		expect(state.items[0]).toMatchObject({
			kind: 'error',
			code: 'provider_error',
			message: 'No answer.',
		});
	});

	it('builds the transcript of a saved session', () => {
		const session: Session = {
			schemaVersion: '0.2',
			id: 's1',
			agent: 'a',
			model: 'm',
			createdAt: '',
			updatedAt: '',
			messages: [
				{ id: 'm1', role: 'user', content: [{ type: 'text', text: 'Hi' }], createdAt: '' },
				{
					id: 'm2',
					role: 'assistant',
					content: [
						{ type: 'text', text: 'Looking.' },
						{
							type: 'tool_call',
							callId: 'c1',
							tool: 'files.read',
							input: { path: 'a' },
						},
					],
					createdAt: '',
				},
				{
					id: 'm3',
					role: 'tool',
					content: [
						{
							type: 'tool_result',
							callId: 'c1',
							tool: 'files.read',
							output: 'no',
							isError: true,
						},
					],
					createdAt: '',
				},
			],
		};
		const state = addUserMessage(fromSession(session), 'Next');
		expect(state.items.map((item) => item.kind)).toEqual(['user', 'text', 'tool', 'user']);
		expect(state.items[2]).toMatchObject({ result: { isError: true } });
	});

	it('writes a compact one-line tool input', () => {
		expect(compactInput({})).toBe('');
		expect(compactInput({ name: 'Cube', position: { x: 1 } })).toBe(
			'name: Cube, position: {"x":1}',
		);
		expect(compactInput({ text: 'x'.repeat(200) }, 20)).toHaveLength(20);
	});
});
