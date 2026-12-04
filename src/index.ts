/**
 * ai-client: the agent API client of the IT Kamianets AI Framework (AI ITKP).
 * https://ai.itkamianets.com/packages/ai-client
 */

export { AgentClient, AgentApiError, describeError, normalizeUrl, type Connection } from './client.js';
export { SseParser, readSse } from './sse.js';
export { checkEvent, checkResponse, checkSchemaVersion, ContractError, EVENT_TYPES } from './validate.js';
export * from './transcript.js';
export type * from '@wawjs/ai-api-schema';
export { SCHEMA_VERSION, isCompatible } from '@wawjs/ai-api-schema';

/** The npm name of this package. */
export const packageName = '@wawjs/ai-client';
