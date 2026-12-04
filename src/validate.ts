import { type Event, isCompatible, SCHEMA_VERSION, schemas } from '@wawjs/ai-api-schema';

/**
 * Cheap checks of what the agent sends, read from the ai-api-schema JSON Schema itself: the event
 * type must be one the schema knows, the schema version must be compatible with the one this app
 * was built for, and every field the schema requires for that type must be there. A full validator
 * (Ajv) would cost the app bundle more than it buys here; the agent validates its own output.
 */

interface ObjectSchema {
	required?: readonly string[];
	properties?: Record<string, { const?: unknown }>;
}

const eventDefs = schemas['event.json'].$defs as unknown as Record<string, ObjectSchema>;

/** The schema's required fields for each event type, keyed by the `type` constant. */
const requiredByType = new Map<string, readonly string[]>(
	Object.values(eventDefs)
		.filter((def) => typeof def.properties?.['type']?.const === 'string')
		.map((def) => [def.properties!['type']!.const as string, def.required ?? []]),
);

/** The event types the schema defines, in schema order. */
export const EVENT_TYPES: readonly string[] = [...requiredByType.keys()];

export class ContractError extends Error {
	override readonly name = 'ContractError';
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Throws a ContractError when the agent speaks a schema version this app does not. */
export function checkSchemaVersion(version: unknown): void {
	if (typeof version !== 'string' || !/^\d+\.\d+$/.test(version)) {
		throw new ContractError('The agent did not send a schema version.');
	}
	if (!isCompatible(version)) {
		throw new ContractError(
			`The agent speaks ai-api-schema ${version}; this app is built for ${SCHEMA_VERSION}.`,
		);
	}
}

/** Checks one parsed stream event against the schema and returns it typed. */
export function checkEvent(value: unknown): Event {
	if (!isRecord(value)) throw new ContractError('The agent sent an event that is not an object.');
	const type = value['type'];
	const required = typeof type === 'string' ? requiredByType.get(type) : undefined;
	if (!required)
		throw new ContractError(`The agent sent an unknown event type: ${String(type)}.`);
	checkSchemaVersion(value['schemaVersion']);
	const missing = required.filter((key) => !(key in value));
	if (missing.length) {
		throw new ContractError(`The ${type} event is missing ${missing.join(', ')}.`);
	}
	if (!Number.isInteger(value['seq']))
		throw new ContractError(`The ${type} event has no seq number.`);
	return value as unknown as Event;
}

/** Checks a JSON response body: an object with a compatible schemaVersion. */
export function checkResponse<T>(value: unknown): T {
	if (!isRecord(value))
		throw new ContractError('The agent answered with something other than JSON.');
	checkSchemaVersion(value['schemaVersion']);
	return value as T;
}
