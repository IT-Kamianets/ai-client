// A small expect() over node:assert, enough for the specs ported from the Agent App (Vitest style).
import assert from 'node:assert/strict';

const matches = (actual, expected) => {
	if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
		if (!actual || typeof actual !== 'object') return false;
		return Object.entries(expected).every(([k, v]) => matches(actual[k], v));
	}
	if (Array.isArray(expected)) return Array.isArray(actual) && expected.length === actual.length && expected.every((v, i) => matches(actual[i], v));
	return Object.is(actual, expected) || (typeof expected === 'object' && assert.deepStrictEqual(actual, expected) === undefined);
};

const throwsLike = (error, expected) => {
	if (expected === undefined) return;
	if (typeof expected === 'function') assert.ok(error instanceof expected, `expected ${expected.name}, got ${error}`);
	else if (expected instanceof RegExp) assert.match(error.message, expected);
	else if (typeof expected === 'string') assert.ok(error.message.includes(expected), error.message);
	else assert.ok(matches(error, expected), `${JSON.stringify(error)} does not match ${JSON.stringify(expected)}`);
};

export function expect(actual) {
	return {
		toBe: (expected) => assert.equal(actual, expected),
		toEqual: (expected) => assert.deepStrictEqual(JSON.parse(JSON.stringify(actual ?? null)), JSON.parse(JSON.stringify(expected ?? null))),
		toMatchObject: (expected) => assert.ok(matches(actual, expected), `${JSON.stringify(actual)} does not match ${JSON.stringify(expected)}`),
		toHaveLength: (length) => assert.equal(actual.length, length),
		toBeUndefined: () => assert.equal(actual, undefined),
		toBeInstanceOf: (type) => assert.ok(actual instanceof type),
		toThrow: (expected) => {
			let error;
			try {
				actual();
			} catch (e) {
				error = e;
			}
			assert.ok(error, 'expected a throw');
			throwsLike(error, expected);
		},
		rejects: {
			toThrow: async (expected) => throwsLike(await actual.then(() => assert.fail('expected a rejection'), (e) => e), expected),
			toMatchObject: async (expected) => throwsLike(await actual.then(() => assert.fail('expected a rejection'), (e) => e), expected),
		},
	};
}
