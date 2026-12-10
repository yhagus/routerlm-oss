import { z } from 'zod';
import type {
  AssistantContentPart,
  FunctionTool,
  InferenceMessage,
  InferenceRequest,
  InferenceResponse,
  InferenceStreamEvent,
  ReasoningEffort,
  StopReason,
  ToolChoice,
  TokenUsage,
  UserContentPart,
} from '@/inference/models/internal-format';
import { isJsonObject } from '@/inference/protocols/json-object';
import type { ServerSentEvent } from '@/inference/protocols/server-sent-events';
import {
  type UpstreamHttpRequest,
  UpstreamProtocolError,
  type UpstreamProtocolConverter,
  type UpstreamStreamParser,
  type UpstreamTarget,
} from '@/inference/protocols/upstream-protocol-converter';

const CREATE_PATH = '/interactions:createPerUserQuota';
const STREAM_END = '[DONE]';
const SKIP_THOUGHT_SIGNATURE = 'skip_thought_signature_validator';

type GenerationConfig = {
  thinking_level?: ReasoningEffort;
  thinking_summaries?: 'auto';
  max_output_tokens?: number;
  tool_choice?: ToolChoiceConfig | 'auto' | 'none' | 'any';
};

type ToolChoiceConfig = {
  allowed_tools: { mode: 'auto' | 'any' | 'none' | 'validated'; tools?: string[] };
};

function writeRequest(request: InferenceRequest, target: UpstreamTarget): UpstreamHttpRequest {
  const dropped = new Set(target.quirks.droppedParameters ?? []);
  const generationConfig: GenerationConfig = {};
  const thinkingLevel = thinkingLevelOf(request.reasoning?.effort);
  if (thinkingLevel !== undefined) {
    generationConfig.thinking_level = thinkingLevel;
    generationConfig.thinking_summaries = 'auto';
  }
  if (request.maxOutputTokens !== undefined && !dropped.has('max_output_tokens')) {
    generationConfig.max_output_tokens = request.maxOutputTokens;
  }
  const toolChoice = request.toolChoice && writeToolChoice(request.toolChoice);
  if (toolChoice !== undefined) {
    generationConfig.tool_choice = toolChoice;
  }
  const systemInstruction = request.system.map((part) => part.text).join('\n\n');
  const body: Record<string, unknown> = {
    model: target.upstreamModelId,
    store: false,
    stream: true,
    input: writeSteps(request.messages),
  };
  if (systemInstruction !== '') {
    body.system_instruction = systemInstruction;
  }
  if (request.tools.length > 0) {
    body.tools = request.tools.map(writeTool);
  }
  if (Object.keys(generationConfig).length > 0) {
    body.generation_config = generationConfig;
  }
  return {
    url: `${target.baseUrl.replace(/\/+$/, '')}${CREATE_PATH}`,
    headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify(body),
    sentParameters: {
      maxOutputTokens: generationConfig.max_output_tokens ?? null,
      reasoningEffort: thinkingLevel ?? null,
      thinkingBudgetTokens: null,
    },
    ...(request.stream === null && { isAnsweredAsStream: true }),
  };
}

function thinkingLevelOf(effort: ReasoningEffort | undefined): ReasoningEffort | undefined {
  return effort === undefined || effort === 'none' ? undefined : effort;
}

function writeToolChoice(choice: ToolChoice): GenerationConfig['tool_choice'] {
  switch (choice.type) {
    case 'auto':
    case 'none':
      return choice.type;
    case 'required':
      return 'any';
    case 'tool':
      return { allowed_tools: { mode: 'any', tools: [choice.name] } };
  }
}

function writeTool(tool: FunctionTool): Record<string, unknown> {
  return {
    type: 'function',
    name: tool.name,
    ...(tool.description !== undefined && { description: tool.description }),
    parameters: tool.parameters,
  };
}

function writeSteps(messages: readonly InferenceMessage[]): Record<string, unknown>[] {
  const toolNames = new Map<string, string>();
  const steps: Record<string, unknown>[] = [];
  for (const message of messages) {
    switch (message.role) {
      case 'user': {
        const content = message.content.map(writeUserPart);
        if (content.length > 0) {
          steps.push({ type: 'user_input', content });
        }
        break;
      }
      case 'tool': {
        const name = toolNames.get(message.toolCallId);
        steps.push({
          type: 'function_result',
          call_id: message.toolCallId,
          ...(name !== undefined && { name }),
          result: writeToolResult(message.content),
        });
        break;
      }
      case 'assistant': {
        const produced = writeAssistantSteps(message.content, toolNames);
        steps.push(...produced);
        break;
      }
    }
  }
  return steps;
}

function writeUserPart(part: UserContentPart): Record<string, unknown> {
  if (part.type === 'text') {
    return { type: 'text', text: part.text };
  }
  if (part.source.type === 'base64') {
    return { type: 'image', mime_type: part.source.mediaType, data: part.source.data };
  }
  throw new UpstreamProtocolError(
    'The Interactions API takes images as base64 data, never as a URL',
  );
}

function writeToolResult(content: readonly UserContentPart[]): string | Record<string, unknown>[] {
  if (content.every((part) => part.type === 'text')) {
    return content.map((part) => (part.type === 'text' ? part.text : '')).join('\n');
  }
  return content.map(writeUserPart);
}

function writeAssistantSteps(
  content: readonly AssistantContentPart[],
  toolNames: Map<string, string>,
): Record<string, unknown>[] {
  const steps: Record<string, unknown>[] = [];
  let output: { type: 'model_output'; content: { type: 'text'; text: string }[] } | undefined;
  let signed = false;
  for (const part of content) {
    switch (part.type) {
      case 'reasoning':
        signed ||= part.signature !== undefined;
        steps.push({
          type: 'thought',
          ...(part.signature !== undefined && { signature: part.signature }),
          ...(part.text.trim() !== '' && { summary: [{ type: 'text', text: part.text }] }),
        });
        output = undefined;
        break;
      case 'text': {
        if (part.text === '') {
          break;
        }
        if (output === undefined) {
          output = { type: 'model_output', content: [] };
          steps.push(output);
        }
        output.content.push({ type: 'text', text: part.text });
        break;
      }
      case 'tool-call': {
        if (!signed) {
          steps.push({ type: 'thought', signature: SKIP_THOUGHT_SIGNATURE });
          signed = true;
        }
        output = undefined;
        toolNames.set(part.id, part.name);
        steps.push({
          type: 'function_call',
          id: part.id,
          name: part.name,
          arguments: jsonArgumentsOf(part.arguments),
        });
        break;
      }
    }
  }
  return steps;
}

function jsonArgumentsOf(argumentsText: string): Record<string, unknown> {
  if (argumentsText.trim() === '') {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(argumentsText);
    return isJsonObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

const stepSchema = z.object({
  type: z.string(),
  id: z.string().nullish(),
  name: z.string().nullish(),
  call_id: z.string().nullish(),
  signature: z.string().nullish(),
  arguments: z.unknown().optional(),
  content: z.array(z.unknown()).nullish(),
  summary: z.array(z.unknown()).nullish(),
  result: z.unknown().optional(),
  is_error: z.boolean().nullish(),
});

const usageSchema = z.object({
  total_input_tokens: z.number().nullish(),
  total_output_tokens: z.number().nullish(),
  total_cached_tokens: z.number().nullish(),
  total_thought_tokens: z.number().nullish(),
});

const interactionSchema = z.object({
  id: z.string().nullish(),
  status: z.string(),
  steps: z.array(stepSchema).nullish(),
  usage: usageSchema.nullish(),
});

function usageOf(usage: z.infer<typeof usageSchema> | null | undefined): TokenUsage {
  const cached = usage?.total_cached_tokens ?? null;
  const input = usage?.total_input_tokens ?? null;
  return {
    inputTokens: input === null ? null : input - (cached ?? 0),
    outputTokens: usage?.total_output_tokens ?? null,
    cacheReadTokens: cached,
    cacheWriteTokens: null,
    reasoningTokens: usage?.total_thought_tokens ?? null,
    creditCost: null,
  };
}

function stopReasonOf(status: string): StopReason {
  switch (status) {
    case 'completed':
      return 'end';
    case 'requires_action':
      return 'tool-calls';
    case 'incomplete':
      return 'max-tokens';
    default:
      return 'other';
  }
}

function parseResponse(body: unknown): InferenceResponse {
  const interaction = interactionSchema.safeParse(body);
  if (!interaction.success) {
    throw new UpstreamProtocolError(`Not an interaction: ${interaction.error.message}`);
  }
  const content: AssistantContentPart[] = [];
  for (const step of interaction.data.steps ?? []) {
    switch (step.type) {
      case 'thought':
        content.push({
          type: 'reasoning',
          text: textOfContent(step.summary),
          ...(step.signature != null && { signature: step.signature }),
        });
        break;
      case 'model_output':
        content.push({ type: 'text', text: textOfContent(step.content) });
        break;
      case 'function_call':
        content.push({
          type: 'tool-call',
          id: step.id ?? '',
          name: step.name ?? '',
          arguments: JSON.stringify(step.arguments ?? {}),
        });
        break;
    }
  }
  return {
    content,
    stopReason: stopReasonOf(interaction.data.status),
    usage: usageOf(interaction.data.usage),
  };
}

function textOfContent(content: readonly unknown[] | null | undefined): string {
  if (content == null) {
    return '';
  }
  return content
    .flatMap((part) =>
      isJsonObject(part) && part.type === 'text' && typeof part.text === 'string'
        ? [part.text]
        : [],
    )
    .join('');
}

const eventSchema = z.object({
  event_type: z.string(),
  index: z.number().nullish(),
  step: stepSchema.nullish(),
  delta: z
    .object({
      type: z.string(),
      text: z.string().nullish(),
      content: z.unknown().optional(),
      signature: z.string().nullish(),
      arguments: z.string().nullish(),
    })
    .nullish(),
  interaction: interactionSchema.nullish(),
  error: z.object({ message: z.string().nullish() }).nullish(),
});

class InteractionStreamParser implements UpstreamStreamParser {
  isDone = false;
  private readonly toolCalls = new Map<number, { arguments: string; complete: unknown }>();
  private readonly signatures = new Map<number, string>();

  parse({ data }: ServerSentEvent): InferenceStreamEvent[] {
    if (data === STREAM_END) {
      this.isDone = true;
      return [];
    }
    const parsed = eventSchema.safeParse(parseJson(data));
    if (!parsed.success) {
      throw new UpstreamProtocolError(`Not an interaction stream event: ${parsed.error.message}`);
    }
    const event = parsed.data;
    switch (event.event_type) {
      case 'step.start':
        return this.start(event.index, event.step);
      case 'step.delta':
        return this.delta(event.index, event.delta);
      case 'step.stop':
        return this.stop(event.index);
      case 'interaction.completed':
        return this.completed(event.interaction);
      case 'error':
        throw new UpstreamProtocolError(
          event.error?.message ?? 'The upstream reported an error mid-stream',
        );
      default:
        return [];
    }
  }

  end(): InferenceStreamEvent[] {
    return [];
  }

  private start(
    index: number | null | undefined,
    step: z.infer<typeof stepSchema> | null | undefined,
  ): InferenceStreamEvent[] {
    if (index == null || step == null) {
      return [];
    }
    switch (step.type) {
      case 'thought':
        if (step.signature != null) {
          this.signatures.set(index, step.signature);
        }
        return [];
      case 'function_call': {
        this.toolCalls.set(index, {
          arguments: '',
          complete: step.arguments ?? {},
        });
        return [
          {
            type: 'tool-call-start',
            index,
            id: step.id ?? '',
            name: step.name ?? '',
          },
        ];
      }
      default:
        return [];
    }
  }

  private delta(
    index: number | null | undefined,
    delta: z.infer<typeof eventSchema>['delta'],
  ): InferenceStreamEvent[] {
    if (index == null || delta == null) {
      return [];
    }
    switch (delta.type) {
      case 'text':
        return delta.text ? [{ type: 'text-delta', text: delta.text }] : [];
      case 'thought_summary': {
        const text =
          isJsonObject(delta.content) && typeof delta.content.text === 'string'
            ? delta.content.text
            : '';
        return text === '' ? [] : [{ type: 'reasoning-delta', text }];
      }
      case 'thought_signature': {
        const signature = delta.signature ?? '';
        if (signature === '') {
          return [];
        }
        this.signatures.set(index, (this.signatures.get(index) ?? '') + signature);
        return [];
      }
      case 'arguments_delta': {
        const call = this.toolCalls.get(index);
        if (call === undefined || !delta.arguments) {
          return [];
        }
        call.arguments += delta.arguments;
        return [{ type: 'tool-call-delta', index, argumentsDelta: delta.arguments }];
      }
      default:
        return [];
    }
  }

  private stop(index: number | null | undefined): InferenceStreamEvent[] {
    if (index == null) {
      return [];
    }
    const events: InferenceStreamEvent[] = [];
    const signature = this.signatures.get(index);
    if (signature !== undefined) {
      this.signatures.delete(index);
      events.push({ type: 'reasoning-signature', signature });
    }
    const call = this.toolCalls.get(index);
    if (call !== undefined) {
      this.toolCalls.delete(index);
      if (call.arguments === '') {
        events.push({
          type: 'tool-call-delta',
          index,
          argumentsDelta: JSON.stringify(call.complete ?? {}),
        });
      }
    }
    return events;
  }

  private completed(
    interaction: z.infer<typeof interactionSchema> | null | undefined,
  ): InferenceStreamEvent[] {
    this.isDone = true;
    if (interaction == null) {
      throw new UpstreamProtocolError('The interaction completed without a result');
    }
    return [
      { type: 'usage', usage: usageOf(interaction.usage) },
      { type: 'finish', stopReason: stopReasonOf(interaction.status) },
    ];
  }
}

function parseJson(data: string): unknown {
  try {
    return JSON.parse(data);
  } catch (error) {
    throw new UpstreamProtocolError('A stream chunk is not JSON', { cause: error });
  }
}

function startStream(): UpstreamStreamParser {
  return new InteractionStreamParser();
}

export const googleInteractionsUpstreamConverter: UpstreamProtocolConverter = {
  protocol: 'google-interactions',
  writeRequest,
  parseResponse,
  startStream,
};
