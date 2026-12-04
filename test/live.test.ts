// The client against a real ai-core agent (scripted model): the contract both sides build on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAgent, defineTool } from '@wawjs/ai-core';
import { scriptedProvider, textStep, toolStep } from '@wawjs/ai-core/testing';
import { AgentApiError, AgentClient, applyEvent, emptyTranscript, normalizeUrl, type Event } from '../dist/index.js';

test('every endpoint works against ai-core', async () => {
	let deleted = 0;
	const del = defineTool({
		name: 'notes.delete',
		description: 'Deletes a note.',
		input: { type: 'object', properties: { id: { type: 'string' } } },
		access: ['delete'],
		summary: ({ id }: { id?: string }) => `Delete note ${id}.`,
		run: () => (deleted++, 'deleted'),
	});
	const agent = createAgent({ name: 'notes', provider: scriptedProvider([toolStep('notes.delete', { id: '3' }), textStep('Gone.')]), tools: [del] });
	const server = await agent.serve({ token: 't'.repeat(40) });
	let asked = 0;
	const client = new AgentClient({ url: `${server.url}/`, token: () => (asked++, 't'.repeat(40)) });
	try {
		assert.equal((await client.info()).agent.name, 'notes');
		assert.ok(asked > 0, 'a token function is called per request');

		const project = await client.createProject({ name: 'Home' });
		const session = await client.createSession({ projectId: project.id, title: 'Notes' });
		assert.equal(session.projectId, project.id);
		assert.equal((await client.listProjects()).projects[0].sessionCount, 1);
		assert.equal((await client.updateProject(project.id, { name: 'House' })).name, 'House');
		assert.equal((await client.getProject(project.id)).name, 'House');

		let state = emptyTranscript;
		const events: Event[] = [];
		for await (const event of client.sendMessage(session.id, 'delete note 3')) {
			events.push(event);
			state = applyEvent(state, event);
			if (event.type === 'approval_request') await client.approve(session.id, { callId: event.callId, approved: true });
		}
		assert.equal(deleted, 1);
		assert.equal(events.at(-1)?.type, 'done');
		assert.deepEqual(state.items.map((i) => i.kind), ['tool', 'text']);

		const moved = await client.updateSession(session.id, { projectId: null, title: 'Old notes' });
		assert.deepEqual([moved.title, moved.projectId], ['Old notes', undefined]);
		await client.deleteProject(project.id);
		assert.equal((await client.listProjects()).projects.length, 0);
		await client.deleteSession(session.id);
		await assert.rejects(client.getSession(session.id), (e: unknown) => e instanceof AgentApiError && e.status === 404 && e.code === 'not_found');

		const wrong = new AgentClient({ url: server.url, token: 'nope' });
		await assert.rejects(wrong.info(), (e: unknown) => e instanceof AgentApiError && e.code === 'unauthorized');
	} finally {
		await server.close();
	}
});

test('addresses: full http(s) URLs or paths on this site', () => {
	assert.equal(normalizeUrl(' /agents/waw-code/ '), '/agents/waw-code');
	assert.equal(normalizeUrl('https://ai.example.com/agents/x/'), 'https://ai.example.com/agents/x');
	assert.throws(() => normalizeUrl('//evil.example'), AgentApiError);
	assert.throws(() => normalizeUrl('ftp://x'), AgentApiError);
});
