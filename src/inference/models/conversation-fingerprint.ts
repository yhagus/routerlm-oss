import { createHash } from 'node:crypto';
import type { CacheMarker, InferenceRequest } from './internal-format';

const CONVERSATION_ID_LENGTH = 8;

export function conversationFingerprintOf(clientRequest: InferenceRequest): string {
  const firstUserMessage = clientRequest.messages.find((message) => message.role === 'user');
  const sameThroughTheConversation = {
    system: clientRequest.system.map(withoutCacheMarker),
    tools: clientRequest.tools.map(withoutCacheMarker),
    firstUserMessage: firstUserMessage ? firstUserMessage.content.map(withoutCacheMarker) : null,
  };
  return createHash('sha256').update(canonicalJsonOf(sameThroughTheConversation)).digest('hex');
}

export function conversationIdOf(conversationFingerprint: string): string {
  return conversationFingerprint.slice(0, CONVERSATION_ID_LENGTH);
}

function withoutCacheMarker<Part extends { cacheMarker?: CacheMarker }>({
  cacheMarker: _cacheMarker,
  ...part
}: Part): Omit<Part, 'cacheMarker'> {
  return part;
}

function canonicalJsonOf(value: unknown): string {
  return JSON.stringify(value, (_key, nested: unknown) =>
    typeof nested === 'object' && nested !== null && !Array.isArray(nested)
      ? Object.fromEntries(Object.entries(nested).sort(byKey))
      : nested,
  );
}

function byKey([left]: [string, unknown], [right]: [string, unknown]): number {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}
