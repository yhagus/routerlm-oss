import { z } from 'zod';
import type {
  AssistantContentPart,
  FunctionTool,
  InferenceMessage,
  InferenceRequest,
  InferenceResponse,
  InferenceStreamEvent,
  ToolChoice,
  UserContentPart,
} from '@/inference/models/internal-format';
import type { ServerSentEvent } from '@/inference/protocols/server-sent-events';
import {
  type UpstreamHttpRequest,
  UpstreamProtocolError,
  type UpstreamProtocolConverter,
  type UpstreamStreamParser,
  type UpstreamTarget,
} from '@/inference/protocols/upstream-protocol-converter';
import { perchAddressOf } from './perch-model';
import { PERCH_CLIENT_SURFACE, PERCH_LANE, PERCH_MODEL_CALL_PATH } from './perch-wire';
import { perchUsageSchema, stopReasonOf, tokenUsageOf } from './perch-usage';

const PART_SEPARATOR = '\n\n';

function writeRequest(request: InferenceRequest, target: UpstreamTarget): UpstreamHttpRequest {
  const body: Record<string, unknown> = {
    request: writeEnvelope(request, target),
    lane: PERCH_LANE,
    strictManual: false,
    preferredModelId: null,
    avoidModelIds: [],
    attribution: null,
    clientSurface: PERCH_CLIENT_SURFACE,
    ...perchAddressOf(target.upstreamModelId),
  };
  return {
    url: `${target.baseUrl.replace(/\/+$/, '')}${PERCH_MODEL_CALL_PATH}`,
    headers: {
      'content-type': 'application/json',
      accept: 'text/event-stream',
    },
    body: JSON.stringify(body),
    sentParameters: {
      maxOutputTokens: request.maxOutputTokens ?? target.maxOutputTokens ?? null,
      reasoningEffort: null,
      thinkingBudgetTokens: null,
    },
    isAnsweredAsStream: true,
  };
}

function writeEnvelope(request: InferenceRequest, target: UpstreamTarget): Record<string, unknown> {
  const envelope: Record<string, unknown> = {
    messages: writeMessages(request),
  };
  if (request.tools.length > 0) {
    envelope.tools = request.tools.map(writeTool);
    envelope.toolChoice = writeToolChoice(request.toolChoice);
  }
  if (request.temperature !== undefined) {
    envelope.temperature = request.temperature;
  }
  const maxTokens = request.maxOutputTokens ?? target.maxOutputTokens;
  if (maxTokens !== undefined) {
    envelope.maxTokens = maxTokens;
  }
  if (request.stopSequences !== undefined && request.stopSequences.length > 0) {
    envelope.stop = request.stopSequences;
  }
  return envelope;
}

function writeMessages(request: InferenceRequest): Record<string, unknown>[] {
  const system = request.system.map((part) => part.text).join(PART_SEPARATOR);
  return [
    ...(system === '' ? [] : [{ role: 'system', content: system }]),
    ...request.messages.flatMap(writeMessage),
  ];
}

function writeMessage(message: InferenceMessage): Record<string, unknown>[] {
  switch (message.role) {
    case 'user':
      return [{ role: 'user', content: writeUserContent(message.content) }];
    case 'tool':
      return [
        {
          role: 'tool',
          tool_call_id: message.toolCallId,
          content: message.content
            .flatMap((part) => (part.type === 'text' ? [part.text] : []))
            .join(PART_SEPARATOR),
        },
      ];
    case 'assistant':
      return [writeAssistantMessage(message.content)];
  }
}

function writeUserContent(content: UserContentPart[]): string | Record<string, unknown>[] {
  const [first] = content;
  if (content.length === 1 && first.type === 'text') {
    return first.text;
  }
  return content.map((part) =>
    part.type === 'text'
      ? { type: 'text', text: part.text }
      : { type: 'image_url', image_url: { url: imageUrlOf(part.source) } },
  );
}

function imageUrlOf(source: Extract<UserContentPart, { type: 'image' }>['source']): string {
  return source.type === 'url' ? source.url : `data:${source.mediaType};base64,${source.data}`;
}

function writeAssistantMessage(content: AssistantContentPart[]): Record<string, unknown> {
  const text = content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('');
  const toolCalls = content.flatMap((part) => (part.type === 'tool-call' ? [part] : []));
  const message: Record<string, unknown> = {
    role: 'assistant',
    content: text === '' ? null : text,
  };
  if (toolCalls.length > 0) {
    message.tool_calls = toolCalls.map((call) => ({
      id: call.id,
      type: 'function',
      function: { name: call.name, arguments: call.arguments },
    }));
  }
  return message;
}

function writeTool(tool: FunctionTool): Record<string, unknown> {
  return {
    type: 'function',
    function: {
      name: tool.name,
      ...(tool.description === undefined ? {} : { description: tool.description }),
      parameters: tool.parameters,
    },
  };
}

function writeToolChoice(choice: ToolChoice | undefined): string {
  switch (choice?.type) {
    case 'none':
      return 'none';
    case 'required':
      return 'required';
    case 'tool':
      return choice.name;
    default:
      return 'auto';
  }
}

const responseSchema = z.object({
  text: z.string().nullish(),
  content: z.string().nullish(),
  toolCalls: z.array(z.unknown()).nullish(),
  finishReason: z.unknown(),
  model: z.string().nullish(),
  usage: z.unknown(),
});

function parseResponse(body: unknown): InferenceResponse {
  const parsed = responseSchema.safeParse(body);
  if (!parsed.success) {
    throw new UpstreamProtocolError('The upstream body is not a Perch answer');
  }
  const { text, content, toolCalls, finishReason, model, usage } = parsed.data;
  const parts: AssistantContentPart[] = [];
  const answer = text ?? content ?? '';
  if (answer !== '') {
    parts.push({ type: 'text', text: answer });
  }
  parts.push(...toolCallPartsOf(toolCalls));
  return {
    content: parts,
    stopReason: stopReasonOf(finishReason),
    usage: tokenUsageOf(perchUsageSchema.parse(usage)),
    servedModelName: model ?? undefined,
  };
}

const toolCallSchema = z.object({
  id: z.string().nullish(),
  name: z.string().nullish(),
  arguments: z.unknown().nullish(),
  function: z.object({ name: z.string().nullish(), arguments: z.unknown().nullish() }).nullish(),
});

function toolCallPartsOf(toolCalls: unknown[] | null | undefined): AssistantContentPart[] {
  return (toolCalls ?? []).flatMap((call): AssistantContentPart[] => {
    const parsed = toolCallSchema.safeParse(call);
    if (!parsed.success) return [];
    const record = parsed.data;
    const name = record.function?.name ?? record.name;
    if (name === null || name === undefined) return [];
    const rawArguments = record.function?.arguments ?? record.arguments ?? '{}';
    return [
      {
        type: 'tool-call',
        id: record.id ?? `call_${name}`,
        name,
        arguments: typeof rawArguments === 'string' ? rawArguments : JSON.stringify(rawArguments),
      },
    ];
  });
}

const FRAME_TYPES = [
  'reasoning_delta',
  'answer_delta',
  'tool_call_delta',
  'tool_use_end',
  'stream_restart',
  'done',
] as const;

const frameSchema = z.object({
  type: z.enum(FRAME_TYPES),
  text: z.string().nullish(),
  delta: z.string().nullish(),
  index: z.number().nullish(),
  id: z.string().nullish(),
  name: z.string().nullish(),
  arguments: z.string().nullish(),
  finishReason: z.unknown().optional(),
  model: z.string().nullish(),
  usage: z.unknown().optional(),
});

function parseFrame(data: string, streamedAnswer: string): InferenceStreamEvent[] {
  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch (error) {
    throw new UpstreamProtocolError('A Perch stream frame is not JSON', { cause: error });
  }
  const frame = frameSchema.safeParse(json);
  if (!frame.success) {
    return [];
  }
  const value = frame.data;
  switch (value.type) {
    case 'reasoning_delta':
      return textOf(value).map((text) => ({ type: 'reasoning-delta', text }));
    case 'answer_delta':
      return textOf(value).map((text) => ({ type: 'text-delta', text }));
    case 'tool_call_delta': {
      const events: InferenceStreamEvent[] = [];
      const index = value.index ?? 0;
      if (value.name !== null && value.name !== undefined) {
        events.push({
          type: 'tool-call-start',
          index,
          id: value.id ?? `call_${index}`,
          name: value.name,
        });
      }
      const argumentsDelta = value.arguments ?? value.delta;
      if (argumentsDelta !== null && argumentsDelta !== undefined) {
        events.push({ type: 'tool-call-delta', index, argumentsDelta });
      }
      return events;
    }
    case 'tool_use_end':
      return [];
    case 'stream_restart':
      throw new UpstreamProtocolError('Perch restarted the stream after delivering output');
    case 'done':
      return doneEventsOf(value, streamedAnswer);
  }
}

function textOf(value: { text?: string | null; delta?: string | null }): string[] {
  const text = value.text ?? value.delta ?? '';
  return text === '' ? [] : [text];
}

function doneEventsOf(
  value: z.infer<typeof frameSchema>,
  streamedAnswer: string,
): InferenceStreamEvent[] {
  const events: InferenceStreamEvent[] = [];
  const answer = value.text ?? '';
  if (answer !== '' && answer !== streamedAnswer) {
    events.push({ type: 'text-delta', text: answer });
  }
  events.push({ type: 'finish', stopReason: stopReasonOf(value.finishReason) });
  events.push({
    type: 'usage',
    usage: tokenUsageOf(perchUsageSchema.parse(value.usage)),
    servedModelName: value.model ?? undefined,
  });
  return events;
}

class PerchStreamParser implements UpstreamStreamParser {
  private done = false;
  private streamedAnswer = '';

  parse(event: ServerSentEvent): InferenceStreamEvent[] {
    if (event.data === '[DONE]') {
      this.done = true;
      return [];
    }
    const events = parseFrame(event.data, this.streamedAnswer);
    for (const parsed of events) {
      if (parsed.type === 'text-delta') this.streamedAnswer += parsed.text;
    }
    if (events.some((parsed) => parsed.type === 'finish')) {
      this.done = true;
    }
    return events;
  }

  get isDone(): boolean {
    return this.done;
  }

  end(): InferenceStreamEvent[] {
    return this.done ? [] : [{ type: 'finish', stopReason: 'other' }];
  }
}

export const perchUpstreamConverter: UpstreamProtocolConverter = {
  protocol: 'perch',
  writeRequest,
  parseResponse,
  startStream: () => new PerchStreamParser(),
};
