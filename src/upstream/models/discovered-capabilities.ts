import { z } from 'zod';
import { CAPABILITIES, type Capability, type ModelKind } from '@/db/schemas';

const chatSignals: Partial<Record<Capability, string[]>> = {
  vision: ['vision', 'supports_vision'],
  tools: [
    'tools',
    'tool_calling',
    'function_calling',
    'tool_call',
    'supports_function_calling',
    'supports_tools',
  ],
  reasoning: ['reasoning', 'reasoning_effort', 'supports_reasoning'],
  'structured-output': [
    'structured_output',
    'structured_outputs',
    'json_schema',
    'supports_structured_output',
    'supports_structured_outputs',
    'supports_json_schema',
  ],
};

const metadata = z.record(z.string(), z.unknown());
function record(value: unknown) {
  return metadata.safeParse(value).data ?? {};
}

function tokens(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim().toLowerCase().replaceAll('-', '_'));
}

export function discoveredCapabilities(
  item: Record<string, unknown>,
  kind: ModelKind,
): Capability[] | undefined {
  if (kind !== 'chat' && kind !== 'video') return undefined;
  const flags = record(item.capabilities);
  const declared = tokens(item.capabilities);
  const parameters = tokens(item.supported_parameters);
  const inputs = [
    ...tokens(item.input_modalities),
    ...tokens(record(item.architecture).input_modalities),
    ...tokens(record(item.modalities).input),
  ];
  const detected = CAPABILITIES.filter((capability) => {
    const aliases = chatSignals[capability];
    if (!aliases) {
      const key = capability.replaceAll('-', '_');
      return (
        kind === 'video' &&
        (declared.includes(key) || flags[key] === true || flags[capability] === true)
      );
    }
    if (kind !== 'chat') return false;
    const values = aliases.flatMap((key) => [
      flags[key],
      item[key],
      flags[key.replaceAll('_', '-')],
    ]);
    if (values.includes(false)) return false;
    if (values.includes(true) || aliases.some((key) => declared.includes(key))) return true;
    switch (capability) {
      case 'vision':
        return inputs.includes('image');
      case 'tools':
        return parameters.includes('tools') || parameters.includes('functions');
      case 'reasoning':
        return parameters.includes('reasoning') || parameters.includes('reasoning_effort');
      case 'structured-output':
        return parameters.some((key) =>
          ['structured_outputs', 'structured_output', 'json_schema'].includes(key),
        );
      default:
        return false;
    }
  });
  return detected.length ? detected : undefined;
}
