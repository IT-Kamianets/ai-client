/**
 * A small Server-Sent Events reader for the agent's message stream.
 *
 * EventSource cannot send a POST body or an Authorization header, so the app reads the fetch
 * response body itself. ai-api-schema sends one JSON Event per `data:` line, events separated by a
 * blank line. This parser follows the SSE rules that matter for that: CRLF or LF line ends, several
 * `data:` lines joined with a newline, comments (`:`) and other fields ignored.
 */

/** Feeds text chunks in, gets the data payload of every complete event out. */
export class SseParser {
	private buffer = '';
	private data: string[] = [];

	/** Adds a chunk of the stream and returns the payloads of the events it completed. */
	push(chunk: string): string[] {
		this.buffer += chunk;
		const out: string[] = [];
		let newline: number;
		while ((newline = this.buffer.search(/\r\n|\r|\n/)) !== -1) {
			const line = this.buffer.slice(0, newline);
			// A lone \r at the very end may be the first half of \r\n: wait for the next chunk.
			if (this.buffer[newline] === '\r' && newline === this.buffer.length - 1) break;
			const width = this.buffer.startsWith('\r\n', newline) ? 2 : 1;
			this.buffer = this.buffer.slice(newline + width);
			this.line(line, out);
		}
		return out;
	}

	/** Ends the stream: an event without its closing blank line still counts. */
	end(): string[] {
		const out: string[] = [];
		if (this.buffer) this.line(this.buffer, out);
		this.buffer = '';
		this.line('', out);
		return out;
	}

	private line(line: string, out: string[]): void {
		if (line === '') {
			if (this.data.length) out.push(this.data.join('\n'));
			this.data = [];
			return;
		}
		if (line.startsWith(':')) return;
		const colon = line.indexOf(':');
		const field = colon === -1 ? line : line.slice(0, colon);
		if (field !== 'data') return;
		let value = colon === -1 ? '' : line.slice(colon + 1);
		if (value.startsWith(' ')) value = value.slice(1);
		this.data.push(value);
	}
}

/** Reads a byte stream (a fetch response body) and yields the data payload of every event. */
export async function* readSse(
	body: ReadableStream<Uint8Array>,
	signal?: AbortSignal,
): AsyncGenerator<string> {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	const parser = new SseParser();
	const onAbort = () => void reader.cancel().catch(() => undefined);
	signal?.addEventListener('abort', onAbort, { once: true });
	try {
		while (true) {
			const { value, done } = await reader.read();
			if (done) break;
			yield* parser.push(decoder.decode(value, { stream: true }));
		}
		yield* parser.push(decoder.decode());
		yield* parser.end();
	} finally {
		signal?.removeEventListener('abort', onAbort);
		reader.releaseLock();
	}
}
