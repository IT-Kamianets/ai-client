import { describe, it } from 'node:test';
import { expect } from './expect.js';
import { readSse, SseParser } from '../dist/index.js';

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
	const encoder = new TextEncoder();
	return new ReadableStream({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
			controller.close();
		},
	});
}

async function collect(chunks: string[]): Promise<string[]> {
	const out: string[] = [];
	for await (const data of readSse(streamOf(chunks))) out.push(data);
	return out;
}

describe('SseParser', () => {
	it('yields one payload per event', () => {
		const parser = new SseParser();
		expect(parser.push('data: {"a":1}\n\ndata: {"b":2}\n\n')).toEqual(['{"a":1}', '{"b":2}']);
	});

	it('waits for the blank line that ends an event', () => {
		const parser = new SseParser();
		expect(parser.push('data: {"a"')).toEqual([]);
		expect(parser.push(':1}\n')).toEqual([]);
		expect(parser.push('\n')).toEqual(['{"a":1}']);
	});

	it('joins several data lines with a newline', () => {
		const parser = new SseParser();
		expect(parser.push('data: one\ndata: two\n\n')).toEqual(['one\ntwo']);
	});

	it('accepts CRLF and CR line ends, also split across chunks', () => {
		const parser = new SseParser();
		expect(parser.push('data: a\r')).toEqual([]);
		expect(parser.push('\n\r\ndata: b\r\r')).toEqual(['a']);
		// The final CR may be half of a CRLF, so the event ends with the next character.
		expect(parser.push('data: c\r\r')).toEqual(['b']);
		expect(parser.end()).toEqual(['c']);
	});

	it('ignores comments, other fields and empty events', () => {
		const parser = new SseParser();
		expect(parser.push(': keep-alive\n\nevent: x\nid: 3\nretry: 10\ndata: ok\n\n\n\n')).toEqual(
			['ok'],
		);
	});

	it('keeps a value without the optional space and a field without a colon', () => {
		const parser = new SseParser();
		expect(parser.push('data:tight\n\ndata\n\n')).toEqual(['tight', '']);
	});

	it('flushes an unterminated event at the end', () => {
		const parser = new SseParser();
		expect(parser.push('data: last')).toEqual([]);
		expect(parser.end()).toEqual(['last']);
	});
});

describe('readSse', () => {
	it('reads payloads from a byte stream split at any point', async () => {
		const text = 'data: {"seq":0}\n\ndata: {"seq":1}\n\n';
		const chunks = text.match(/.{1,5}/gs) ?? [];
		expect(await collect(chunks)).toEqual(['{"seq":0}', '{"seq":1}']);
	});

	it('decodes multi-byte characters split between chunks', async () => {
		const bytes = new TextEncoder().encode('data: Привіт\n\n');
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(bytes.slice(0, 8));
				controller.enqueue(bytes.slice(8));
				controller.close();
			},
		});
		const out: string[] = [];
		for await (const data of readSse(stream)) out.push(data);
		expect(out).toEqual(['Привіт']);
	});

	it('yields the last event when the stream ends without a blank line', async () => {
		expect(await collect(['data: a\n\n', 'data: b'])).toEqual(['a', 'b']);
	});
});
