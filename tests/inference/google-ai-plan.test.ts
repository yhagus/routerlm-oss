import type { NestNodeApplication } from '@nestjs/platform-node';
import type { Database } from '@/db/schemas/relations';
import { type FakeReply, FakeUpstream } from '@tests/support/fake-upstream';
import {
  insertApiKey,
  insertGoogleInteractionsModel,
  setProviderQuirks,
  UPSTREAM_KEY,
} from '@tests/support/inference';
import { createTestApp } from '@tests/support/test-app';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { type ChatClient, startChatClient } from '@tests/support/chat-client';

const TEXT_REQUEST = { model: 'smart', messages: [{ role: 'user', content: 'Hi' }] };

function sse(events: unknown[]): string {
  return `${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('')}data: [DONE]\n\n`;
}

const ANSWER = sse([
  { event_type: 'step.start', index: 0, step: { type: 'thought', summary: [] } },
  {
    event_type: 'step.delta',
    index: 0,
    delta: { type: 'thought_summary', content: { type: 'text', text: 'Thinking.' } },
  },
  { event_type: 'step.delta', index: 0, delta: { type: 'thought_signature', signature: 'sig-1' } },
  { event_type: 'step.stop', index: 0 },
  { event_type: 'step.start', index: 1, step: { type: 'model_output', content: [] } },
  { event_type: 'step.delta', index: 1, delta: { type: 'text', text: 'Hello' } },
  { event_type: 'step.delta', index: 1, delta: { type: 'text', text: '!' } },
  { event_type: 'step.stop', index: 1 },
  {
    event_type: 'interaction.completed',
    interaction: {
      id: 'int-1',
      status: 'completed',
      usage: {
        total_input_tokens: 12,
        total_output_tokens: 8,
        total_cached_tokens: 2,
        total_thought_tokens: 3,
      },
    },
  },
]);

const TOOL_CALL = sse([
  {
    event_type: 'step.start',
    index: 0,
    step: { type: 'function_call', id: 'call-1', name: 'get_weather', arguments: {} },
  },
  {
    event_type: 'step.delta',
    index: 0,
    delta: { type: 'arguments_delta', arguments: '{"location":"Boston"}' },
  },
  { event_type: 'step.stop', index: 0 },
  {
    event_type: 'interaction.completed',
    interaction: { id: 'int-2', status: 'requires_action', usage: { total_input_tokens: 4 } },
  },
]);

const TOOL = {
  type: 'function',
  function: {
    name: 'get_weather',
    description: 'Get the weather',
    parameters: { type: 'object', properties: { location: { type: 'string' } } },
  },
};

describe('Inference from a Google AI Plan (e2e)', () => {
  let app: NestNodeApplication;
  let chatClient: ChatClient;
  let db: Database;
  let upstream: FakeUpstream;
  let apiKey: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    chatClient = await startChatClient(app);
    upstream = await FakeUpstream.start();
  });

  beforeEach(async () => {
    upstream.reset();
    await deleteAllUpstreamData(app);
    const { providerId } = await insertGoogleInteractionsModel(app, db, {
      modelName: 'smart',
      baseUrl: upstream.baseUrl,
    });
    await setProviderQuirks(app, db, providerId, {
      droppedParameters: ['temperature', 'top_p'],
    });
    ({ key: apiKey } = await insertApiKey(app, db));
  });

  afterAll(async () => {
    await upstream.close();
    await chatClient.stop();
    await app.close();
  });

  it('sends the conversation as typed steps on the per-user quota action', async () => {
    upstream.reply({ kind: 'stream', events: ANSWER } satisfies FakeReply);

    const response = await chatClient
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${apiKey}`)
      .send({ ...TEXT_REQUEST, temperature: 0.2, reasoning_effort: 'medium' })
      .expect(200);

    const { path, headers, body } = upstream.lastRequest;

    expect(path).toMatch(/\/interactions:createPerUserQuota$/);
    expect(headers.authorization).toBe(`Bearer ${UPSTREAM_KEY}`);
    expect(body).toMatchObject({
      model: 'acme-large-2026',
      store: false,
      stream: true,
      input: [{ type: 'user_input', content: [{ type: 'text', text: 'Hi' }] }],
      generation_config: { thinking_level: 'medium', thinking_summaries: 'auto' },
    });
    expect(body).not.toHaveProperty('temperature');
    expect(body).not.toHaveProperty('top_p');
    expect(response.body.choices[0].message.content).toBe('Hello!');
    expect(response.body.usage.prompt_tokens).toBe(12);
  });

  it('replays a signed thought before a function call and reads the arguments', async () => {
    upstream.reply({ kind: 'stream', events: TOOL_CALL });

    const response = await chatClient
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${apiKey}`)
      .send({
        model: 'smart',
        messages: [
          { role: 'user', content: 'Weather?' },
          {
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                id: 'call-1',
                type: 'function',
                function: { name: 'get_weather', arguments: '{"location":"Boston"}' },
              },
            ],
          },
          { role: 'tool', tool_call_id: 'call-1', content: '{"weather":"sunny"}' },
        ],
        tools: [TOOL],
      })
      .expect(200);

    const { body } = upstream.lastRequest;
    expect(body).toMatchObject({
      input: [
        { type: 'user_input', content: [{ type: 'text', text: 'Weather?' }] },
        { type: 'thought', signature: 'skip_thought_signature_validator' },
        {
          type: 'function_call',
          id: 'call-1',
          name: 'get_weather',
          arguments: { location: 'Boston' },
        },
        {
          type: 'function_result',
          call_id: 'call-1',
          name: 'get_weather',
          result: '{"weather":"sunny"}',
        },
      ],
      tools: [
        {
          type: 'function',
          name: 'get_weather',
          description: 'Get the weather',
          parameters: { type: 'object', properties: { location: { type: 'string' } } },
        },
      ],
    });
    expect(response.body.choices[0].finish_reason).toBe('tool_calls');
    expect(response.body.choices[0].message.tool_calls[0]).toMatchObject({
      id: 'call-1',
      function: { name: 'get_weather', arguments: '{"location":"Boston"}' },
    });
  });
});
