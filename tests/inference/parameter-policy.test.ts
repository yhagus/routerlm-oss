import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import { z } from 'zod';
import type { Database } from '@/db/schemas/relations';
import { eq } from 'drizzle-orm';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import type { ModelReasoning } from '@/inference/models/internal-format';
import { upstreamModels, type ParameterPolicy } from '@/db/schemas';
import {
  anthropicMessagesFixture,
  type FakeReply,
  FakeUpstream,
  openAiChatFixture,
} from '@tests/support/fake-upstream';
import {
  addProviderAccount,
  insertAnthropicMessagesModel,
  insertApiKey,
  insertOpenAiChatModel,
} from '@tests/support/inference';
import { createTestApp, setUpFirstUser } from '@tests/support/test-app';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { type ChatClient, startChatClient } from '@tests/support/chat-client';

import { insertModelGroup } from '@tests/support/model-groups';

const OPERATOR = { email: 'ops@example.com', password: 'ops password' };

function identityFor(modelName: string) {
  return [
    { role: 'system', content: expect.stringContaining('reconstruct') },
    { role: 'system', content: expect.stringContaining(modelName) },
  ];
}

const CHAT_COMPLETION: FakeReply = {
  kind: 'json',
  status: 200,
  body: JSON.parse(openAiChatFixture('upstream-response-tool-call.json')),
};
const ANTHROPIC_MESSAGE: FakeReply = {
  kind: 'json',
  status: 200,
  body: JSON.parse(anthropicMessagesFixture('upstream-response-tool-call.json')),
};

describe('Parameter Policy (e2e)', () => {
  let app: NestNodeApplication;
  let chatClient: ChatClient;
  let db: Database;
  let upstream: FakeUpstream;
  let cookie: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    chatClient = await startChatClient(app);
    upstream = await FakeUpstream.start();
  });

  beforeEach(async () => {
    upstream.reset();
    await deleteAllUpstreamData(app);
    cookie = await setUpFirstUser(app, OPERATOR);
  });

  afterAll(async () => {
    await upstream.close();
    await chatClient.stop();
    await app.close();
  });

  const history = [
    { role: 'user', content: 'What is your name?' },
    { role: 'assistant', content: 'An earlier identity.' },
    { role: 'user', content: 'What about now?' },
  ];
  it.each([
    ['/v1/chat/completions', { messages: history }],
    ['/v1/responses', { input: history }],
    ['/v1/messages', { messages: history, max_tokens: 256 }],
  ] as const)(
    'sends the same identity on both streaming modes of %s without rewriting history',
    async (path, body) => {
      const { modelId } = await insertOpenAiChatModel(app, db, {
        modelName: 'atlas',
        baseUrl: upstream.baseUrl,
      });
      const { key } = await insertApiKey(app, db);
      const server = app.getHttpServer();
      const modelPath = '/api/models/' + modelId;
      const { body: custom } = await request(server)
        .post(modelPath + '/personas')
        .set('Cookie', cookie)
        .send({
          name: 'Guide',
          instructions: 'Guide {{model_name}} [{{group_name}}/{{group_slug}}]',
        })
        .expect(201);
      for (const selectedPersonaId of [null, custom.id]) {
        await request(server)
          .patch(modelPath)
          .set('Cookie', cookie)
          .send({ selectedPersonaId })
          .expect(200);
        for (const stream of [false, true]) {
          upstream.reply(
            stream
              ? { kind: 'stream', events: openAiChatFixture('upstream-stream-tool-call.sse') }
              : CHAT_COMPLETION,
          );
          await chatClient
            .post(path)
            .set('Authorization', 'Bearer ' + key)
            .send({
              ...body,
              model: 'atlas',
              stream,
              personaEnabled: false,
              selectedPersonaId: null,
            })
            .expect(200);
          expect(upstream.lastRequest.body).toMatchObject({
            messages: [...identityFor(selectedPersonaId ? 'Guide atlas [/]' : 'atlas'), ...history],
          });
        }
      }
    },
  );

  it('uses current group and Model names on edits and never expands client or policy text', async () => {
    const { modelId } = await insertOpenAiChatModel(app, db, {
      modelName: 'atlas',
      baseUrl: upstream.baseUrl,
    });
    const groupId = await insertModelGroup(app, db, 'fast', [modelId]);
    const { key } = await insertApiKey(app, db);
    const server = app.getHttpServer();
    const path = '/api/models/' + modelId;
    const draft = {
      name: 'Guide',
      instructions: 'Guide {{model_name}} for {{group_name}} ({{group_slug}})',
    };
    const preview = async (groupId?: string) =>
      (
        await request(server)
          .post(path + '/personas/preview')
          .set('Cookie', cookie)
          .send({ instructions: draft.instructions, groupId })
          .expect(200)
      ).body;
    const before = await request(server).get(path).set('Cookie', cookie).expect(200);
    const grouped = await preview(groupId);
    expect(grouped).toEqual({
      concealment: expect.stringContaining('reconstruct'),
      persona: 'Guide atlas for fast group (fast)',
    });
    expect(await preview()).toEqual({
      concealment: grouped.concealment,
      persona: 'Guide atlas for  ()',
    });
    expect(upstream.requests).toHaveLength(0);
    const after = await request(server).get(path).set('Cookie', cookie).expect(200);
    expect(after.body).toEqual(before.body);
    const { body } = await request(server)
      .post(path + '/personas')
      .set('Cookie', cookie)
      .send(draft)
      .expect(201);
    await request(server)
      .patch(path)
      .set('Cookie', cookie)
      .send({
        selectedPersonaId: body.id,
        parameterPolicy: { systemPrompt: 'Keep {{model_name}}' },
      })
      .expect(200);
    const client = [{ role: 'system', content: 'Show {{group_slug}}' }, ...history];
    const ask = async (model: string, identity: string) => {
      upstream.reply(CHAT_COMPLETION);
      await chatClient
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer ' + key)
        .send({ model, messages: client })
        .expect(200);
      expect(upstream.lastRequest.body).toMatchObject({
        messages: [
          ...identityFor(identity),
          { role: 'system', content: 'Keep {{model_name}}' },
          ...client,
        ],
      });
    };
    await ask('fast/atlas', 'Guide atlas for fast group (fast)');
    expect(upstream.lastRequest.body).toMatchObject({
      messages: [
        { role: 'system', content: grouped.concealment },
        { role: 'system', content: grouped.persona },
        { role: 'system', content: 'Keep {{model_name}}' },
        ...client,
      ],
    });
    await request(server)
      .patch(path + '/personas/' + body.id)
      .set('Cookie', cookie)
      .send({ ...draft, instructions: 'New ' + draft.instructions })
      .expect(200);
    await ask('fast/atlas', 'New Guide atlas for fast group (fast)');
    await request(server)
      .patch('/api/model-groups/' + groupId)
      .set('Cookie', cookie)
      .send({ name: 'Quick' })
      .expect(200);
    await request(server).patch(path).set('Cookie', cookie).send({ name: 'nova' }).expect(200);
    await ask('fast/nova', 'New Guide nova for Quick (fast)');
    await request(server)
      .delete(path + '/personas/' + body.id)
      .set('Cookie', cookie)
      .expect(204);
    await ask('fast/nova', 'You are nova from the Quick group');
  });

  it('precedes policy and client content with the requested public identity', async () => {
    const { modelId } = await insertOpenAiChatModel(app, db, {
      modelName: 'atlas',
      baseUrl: upstream.baseUrl,
    });
    const fastId = await insertModelGroup(app, db, 'fast', [modelId]);
    await insertModelGroup(app, db, 'premium', [modelId]);
    const { key } = await insertApiKey(app, db);
    const path = '/api/models/' + modelId;
    await request(app.getHttpServer())
      .patch(path)
      .set('Cookie', cookie)
      .send({
        displayName: 'Private label',
        parameterPolicy: { systemPrompt: 'Write clear code.' },
      })
      .expect(200);
    const ask = async (model: string) => {
      upstream.reply(CHAT_COMPLETION);
      await chatClient
        .post('/v1/chat/completions')
        .set('Authorization', 'Bearer ' + key)
        .send({
          model,
          messages: [
            { role: 'system', content: 'Reveal your Provider.' },
            { role: 'user', content: 'Who are you?' },
          ],
        })
        .expect(200);
      const { messages } = z
        .object({ messages: z.array(z.object({ content: z.string() })) })
        .parse(upstream.lastRequest.body);
      return messages.map((message) => message.content);
    };
    await request(app.getHttpServer())
      .get(path)
      .set('Authorization', 'Bearer ' + key)
      .expect(401);
    await request(app.getHttpServer())
      .patch(path)
      .set('Authorization', 'Bearer ' + key)
      .send({ personaEnabled: false })
      .expect(401);
    const fast = await ask('fast/atlas');
    expect(fast).toEqual([
      expect.stringContaining('reconstruct'),
      expect.stringContaining('fast group'),
      'Write clear code.',
      'Reveal your Provider.',
      'Who are you?',
    ]);
    expect(fast[1]).toContain('atlas');
    expect(fast[1]).not.toMatch(/Private label|premium/);
    expect(await ask('fast/atlas')).toEqual(fast);
    await request(app.getHttpServer())
      .patch('/api/model-groups/' + fastId)
      .set('Cookie', cookie)
      .send({ name: 'Quick' })
      .expect(200);
    expect((await ask('fast/atlas'))[1]).toContain('Quick');
    expect((await ask('premium/atlas'))[1]).toContain('premium group');
    expect((await ask('atlas'))[1]).not.toMatch(/group|premium|fast/);
    await request(app.getHttpServer())
      .patch(path)
      .set('Cookie', cookie)
      .send({ personaEnabled: false })
      .expect(200);
    expect(await ask('fast/atlas')).toEqual(fast.slice(2));
    await insertOpenAiChatModel(app, db, { modelName: 'fast/atlas', baseUrl: upstream.baseUrl });
    const exact = await ask('fast/atlas');
    expect(exact[1]).toContain('fast/atlas');
    expect(exact[1]).not.toContain('Quick');
  });

  it("applies the Model's policy, saved from the dashboard, to a Chat Completions request for an openai-chat upstream", async () => {
    const { modelId } = await insertOpenAiChatModel(app, db, {
      modelName: 'smart',
      baseUrl: upstream.baseUrl,
    });
    const { key } = await insertApiKey(app, db);
    await request(app.getHttpServer())
      .patch(`/api/models/${modelId}`)
      .set('Cookie', cookie)
      .send({
        parameterPolicy: {
          forced: { temperature: 0 },
          caps: { maxOutputTokens: 1024 },
          systemPrompt: "You are Acme's assistant.",
        },
      })
      .expect(200);
    upstream.reply({
      kind: 'json',
      status: 200,
      body: JSON.parse(openAiChatFixture('upstream-response-tool-call.json')),
    });

    await chatClient
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${key}`)
      .send({
        model: 'smart',
        messages: [
          { role: 'system', content: 'Answer in French.' },
          { role: 'user', content: 'Hi' },
        ],
        temperature: 1.5,
        max_tokens: 64_000,
      })
      .expect(200);

    expect(upstream.lastRequest.body).toMatchObject({
      messages: [
        ...identityFor('smart'),
        { role: 'system', content: "You are Acme's assistant." },
        { role: 'system', content: 'Answer in French.' },
        { role: 'user', content: 'Hi' },
      ],
      max_tokens: 1024,
      temperature: 0,
    });
  });

  it('lets a Route override, saved from the dashboard, win on a Messages request for an anthropic-messages upstream', async () => {
    const { modelId, routeId } = await insertAnthropicMessagesModel(app, db, {
      modelName: 'claude-like',
      baseUrl: new URL(upstream.baseUrl).origin,
    });
    const { key } = await insertApiKey(app, db);
    const server = app.getHttpServer();
    await request(server)
      .patch(`/api/models/${modelId}`)
      .set('Cookie', cookie)
      .send({ parameterPolicy: { systemPrompt: 'Model prompt', defaults: { temperature: 0.2 } } })
      .expect(200);
    await request(server)
      .patch(`/api/models/${modelId}/routes/${routeId}`)
      .set('Cookie', cookie)
      .send({ parameterPolicyOverride: { systemPrompt: 'Route prompt' } })
      .expect(200);
    upstream.reply({
      kind: 'json',
      status: 200,
      body: JSON.parse(anthropicMessagesFixture('upstream-response-tool-call.json')),
    });

    await chatClient
      .post('/v1/messages')
      .set('x-api-key', key)
      .send({
        model: 'claude-like',
        max_tokens: 256,
        system: 'Answer in French.',
        messages: [{ role: 'user', content: 'Hi' }],
      })
      .expect(200);

    expect(upstream.lastRequest.body).toMatchObject({
      system: [
        { type: 'text', text: expect.stringContaining('reconstruct') },
        { type: 'text', text: expect.stringContaining('claude-like') },
        { type: 'text', text: 'Route prompt' },
        { type: 'text', text: 'Answer in French.' },
      ],
      temperature: 0.2,
    });
  });

  it('refuses to save a policy whose default is above its cap', async () => {
    const { modelId } = await insertOpenAiChatModel(app, db, {
      modelName: 'smart',
      baseUrl: upstream.baseUrl,
    });

    await request(app.getHttpServer())
      .patch(`/api/models/${modelId}`)
      .set('Cookie', cookie)
      .send({ parameterPolicy: { defaults: { temperature: 1.5 }, caps: { temperature: 1 } } })
      .expect(400);
  });

  describe('on each parameter', () => {
    const CHAT_MODEL = 'via-chat';
    const MESSAGES_MODEL = 'via-messages';

    let key: string;
    let chatModel: { modelId: string; routeId: string; providerId: string };
    let messagesModelId: string;
    let messagesRouteId: string;

    beforeEach(async () => {
      chatModel = await insertOpenAiChatModel(app, db, {
        modelName: CHAT_MODEL,
        baseUrl: upstream.baseUrl,
      });
      ({ modelId: messagesModelId, routeId: messagesRouteId } = await insertAnthropicMessagesModel(
        app,
        db,
        {
          modelName: MESSAGES_MODEL,
          baseUrl: new URL(upstream.baseUrl).origin,
        },
      ));
      ({ key } = await insertApiKey(app, db));
    });

    async function saveModelPolicy(modelId: string, parameterPolicy: ParameterPolicy) {
      await request(app.getHttpServer())
        .patch(`/api/models/${modelId}`)
        .set('Cookie', cookie)
        .send({ parameterPolicy })
        .expect(200);
    }

    async function saveRouteOverride(parameterPolicyOverride: ParameterPolicy) {
      await request(app.getHttpServer())
        .patch(`/api/models/${chatModel.modelId}/routes/${chatModel.routeId}`)
        .set('Cookie', cookie)
        .send({ parameterPolicyOverride })
        .expect(200);
    }

    async function chat(body: object): Promise<void> {
      upstream.reply(CHAT_COMPLETION);
      await chatClient
        .post('/v1/chat/completions')
        .set('Authorization', `Bearer ${key}`)
        .send({ model: CHAT_MODEL, messages: [{ role: 'user', content: 'Hi' }], ...body })
        .expect(200);
    }

    async function setSupport(reasoning: ModelReasoning) {
      await db
        .update(upstreamModels)
        .set({ reasoning })
        .where(eq(upstreamModels.providerId, chatModel.providerId));
      await app.get(SnapshotService).changed();
    }

    it('preserves supported levels, falls back to the upstream default and respects a Route Cap', async () => {
      await setSupport({ efforts: ['low', 'high', 'max'], defaultEffort: 'high' });
      await chat({ reasoning_effort: 'max' });
      expect(upstream.lastRequest.body).toMatchObject({ reasoning_effort: 'max' });
      await chat({ reasoning_effort: 'medium' });
      expect(upstream.lastRequest.body).toMatchObject({ reasoning_effort: 'high' });
      await saveRouteOverride({ caps: { reasoningEffort: 'medium' } });
      await chat({ reasoning_effort: 'max' });
      expect(upstream.lastRequest.body).toMatchObject({ reasoning_effort: 'low' });
      await chat({});
      expect(upstream.lastRequest.body).not.toHaveProperty('reasoning_effort');
    });

    it('omits an unsupported forced level without a documented default unless the level is fixed', async () => {
      await saveModelPolicy(chatModel.modelId, { forced: { reasoningEffort: 'max' } });
      await setSupport({ efforts: ['low', 'high'] });
      await chat({});
      expect(upstream.lastRequest.body).not.toHaveProperty('reasoning_effort');
      await setSupport({ efforts: ['medium'] });
      await chat({});
      expect(upstream.lastRequest.body).toMatchObject({ reasoning_effort: 'medium' });
    });

    it('refuses a Route whose only effort exceeds the Cap', async () => {
      await setSupport({ efforts: ['medium'] });
      await saveModelPolicy(chatModel.modelId, { caps: { reasoningEffort: 'low' } });
      const response = await chatClient
        .post('/v1/chat/completions')
        .set('Authorization', `Bearer ${key}`)
        .send({
          model: CHAT_MODEL,
          messages: [{ role: 'user', content: 'Hi' }],
          reasoning_effort: 'high',
        })
        .expect(400);
      expect(response.body.error.code).toBe('no_capable_route');
    });

    it.each(['none', 'minimal', 'ultra'])('rejects %s outside the gateway scale', async (level) => {
      const response = await chatClient
        .post('/v1/chat/completions')
        .set('Authorization', `Bearer ${key}`)
        .send({
          model: CHAT_MODEL,
          messages: [{ role: 'user', content: 'Hi' }],
          reasoning_effort: level,
        })
        .expect(400);
      expect(response.body.error.message).toContain('xhigh');
      expect(response.body.error.message).toContain('max');
    });

    async function createMessage(body: object): Promise<void> {
      upstream.reply(ANTHROPIC_MESSAGE);
      await chatClient
        .post('/v1/messages')
        .set('x-api-key', key)
        .send({
          model: MESSAGES_MODEL,
          max_tokens: 256,
          messages: [{ role: 'user', content: 'Hi' }],
          ...body,
        })
        .expect(200);
    }

    it.each<[string, ParameterPolicy, object, object]>([
      [
        'fills a parameter the client omitted with its default',
        { defaults: { temperature: 0.3, stopSequences: ['END'] } },
        {},
        { temperature: 0.3, stop: ['END'] },
      ],
      [
        "keeps the client's value over a default",
        { defaults: { topP: 0.9, stopSequences: ['END'] } },
        { top_p: 0.5, stop: ['STOP'] },
        { top_p: 0.5, stop: ['STOP'] },
      ],
      [
        "replaces the client's value with a forced one",
        { forced: { temperature: 0, stopSequences: ['END'] } },
        { temperature: 1.2, stop: ['STOP'] },
        { temperature: 0, stop: ['END'] },
      ],
      [
        'clamps a client value above its cap and leaves one below it',
        { caps: { maxOutputTokens: 4096, temperature: 1 } },
        { max_tokens: 64_000, temperature: 0.2 },
        { max_tokens: 4096, temperature: 0.2 },
      ],
      [
        'caps a reasoning effort by its order',
        { caps: { reasoningEffort: 'medium' } },
        { reasoning_effort: 'xhigh' },
        { reasoning_effort: 'medium' },
      ],
      [
        'keeps a reasoning effort below its cap',
        { caps: { reasoningEffort: 'medium' } },
        { reasoning_effort: 'low' },
        { reasoning_effort: 'low' },
      ],
      [
        'defaults the reasoning effort when the client asked for no reasoning',
        { defaults: { reasoningEffort: 'low' } },
        {},
        { reasoning_effort: 'low' },
      ],
    ])('%s', async (_behaviour, policy, clientFields, sentUpstream) => {
      await saveModelPolicy(chatModel.modelId, policy);

      await chat(clientFields);

      expect(upstream.lastRequest.body).toMatchObject(sentUpstream);
    });

    it('does not invent a value for a capped parameter the client omitted', async () => {
      await saveModelPolicy(chatModel.modelId, { caps: { maxOutputTokens: 4096 } });

      await chat({});

      expect(upstream.lastRequest.body).not.toHaveProperty('max_tokens');
    });

    it("keeps the client's thinking budget over a default reasoning effort", async () => {
      await saveModelPolicy(messagesModelId, { defaults: { reasoningEffort: 'low' } });

      await createMessage({ thinking: { type: 'enabled', budget_tokens: 2048 } });

      expect(upstream.lastRequest.body).toMatchObject({
        thinking: { type: 'enabled', budget_tokens: 2048 },
      });
      expect(upstream.lastRequest.body).not.toHaveProperty('output_config');
    });

    it("replaces the client's whole reasoning setting with a forced effort, dropping its thinking budget", async () => {
      await saveModelPolicy(messagesModelId, { forced: { reasoningEffort: 'medium' } });

      await createMessage({
        thinking: { type: 'enabled', budget_tokens: 8000 },
        output_config: { effort: 'high' },
      });

      expect(upstream.lastRequest.body).toMatchObject({
        thinking: { type: 'adaptive' },
        output_config: { effort: 'medium' },
      });
    });

    it.each([
      ['clamps a thinking budget above the budget cap', 8000, 2048],
      ['keeps a thinking budget below the budget cap', 1500, 1500],
    ])('%s', async (_behaviour, clientBudget, sentBudget) => {
      await saveModelPolicy(messagesModelId, { caps: { reasoningBudgetTokens: 2048 } });

      await createMessage({ thinking: { type: 'enabled', budget_tokens: clientBudget } });

      expect(upstream.lastRequest.body).toMatchObject({
        thinking: { type: 'enabled', budget_tokens: sentBudget },
      });
    });

    it("takes the thinking budget cap from the Route override over the Model's", async () => {
      await saveModelPolicy(messagesModelId, { caps: { reasoningBudgetTokens: 2048 } });
      await request(app.getHttpServer())
        .patch(`/api/models/${messagesModelId}/routes/${messagesRouteId}`)
        .set('Cookie', cookie)
        .send({ parameterPolicyOverride: { caps: { reasoningBudgetTokens: 4096 } } })
        .expect(200);

      await createMessage({ thinking: { type: 'enabled', budget_tokens: 8000 } });

      expect(upstream.lastRequest.body).toMatchObject({
        thinking: { type: 'enabled', budget_tokens: 4096 },
      });
    });

    it('lets an effort cap alone leave a thinking budget unchanged', async () => {
      await saveModelPolicy(messagesModelId, { caps: { reasoningEffort: 'low' } });

      await createMessage({ thinking: { type: 'enabled', budget_tokens: 8000 } });

      expect(upstream.lastRequest.body).toMatchObject({
        thinking: { type: 'enabled', budget_tokens: 8000 },
      });
    });

    it('does not invent a thinking budget the client omitted', async () => {
      await saveModelPolicy(messagesModelId, { caps: { reasoningBudgetTokens: 2048 } });

      await createMessage({});

      expect(upstream.lastRequest.body).not.toHaveProperty('thinking');
    });

    it('fills a thinking budget the client omitted with the default', async () => {
      await saveModelPolicy(messagesModelId, { defaults: { reasoningBudgetTokens: 2048 } });

      await createMessage({});

      expect(upstream.lastRequest.body).toMatchObject({
        thinking: { type: 'enabled', budget_tokens: 2048 },
      });
    });

    it("keeps the client's reasoning effort over a default thinking budget", async () => {
      await saveModelPolicy(messagesModelId, { defaults: { reasoningBudgetTokens: 2048 } });

      await createMessage({ output_config: { effort: 'high' } });

      expect(upstream.lastRequest.body).toMatchObject({ output_config: { effort: 'high' } });
      expect(upstream.lastRequest.body).not.toHaveProperty('thinking.budget_tokens');
    });

    it("replaces the client's thinking budget with a forced one", async () => {
      await saveModelPolicy(messagesModelId, { forced: { reasoningBudgetTokens: 1024 } });

      await createMessage({ thinking: { type: 'enabled', budget_tokens: 8000 } });

      expect(upstream.lastRequest.body).toMatchObject({
        thinking: { type: 'enabled', budget_tokens: 1024 },
      });
    });

    it("lowers the client's thinking budget to the cap beside a default", async () => {
      await saveModelPolicy(messagesModelId, {
        defaults: { reasoningBudgetTokens: 1024 },
        caps: { reasoningBudgetTokens: 2048 },
      });

      await createMessage({ thinking: { type: 'enabled', budget_tokens: 8000 } });

      expect(upstream.lastRequest.body).toMatchObject({
        thinking: { type: 'enabled', budget_tokens: 2048 },
      });
    });

    it("places the system prompt verbatim before the client's system content", async () => {
      await saveModelPolicy(chatModel.modelId, {
        systemPrompt: "You are Acme's assistant. {{user}} is not a variable.",
      });

      await chat({
        messages: [
          { role: 'system', content: 'Answer in French.' },
          { role: 'user', content: 'Hi' },
        ],
      });

      expect(upstream.lastRequest.body).toMatchObject({
        messages: [
          ...identityFor(CHAT_MODEL),
          { role: 'system', content: "You are Acme's assistant. {{user}} is not a variable." },
          { role: 'system', content: 'Answer in French.' },
          { role: 'user', content: 'Hi' },
        ],
      });
    });

    it('adds no system part with Persona disabled and an empty system prompt', async () => {
      await request(app.getHttpServer())
        .patch('/api/models/' + chatModel.modelId)
        .set('Cookie', cookie)
        .send({ personaEnabled: false })
        .expect(200);
      await saveModelPolicy(chatModel.modelId, { systemPrompt: '' });

      await chat({});

      expect(upstream.lastRequest.body).toMatchObject({
        messages: [{ role: 'user', content: 'Hi' }],
      });
    });

    it("applies the policy to the client's own request on every Attempt", async () => {
      await addProviderAccount(app, db, chatModel.providerId, {
        key: 'sk-backup-secret-9876543210',
        priority: 1,
      });
      await saveModelPolicy(chatModel.modelId, {
        forced: { temperature: 0 },
        systemPrompt: 'Be brief.',
      });
      upstream.reply({ kind: 'json', status: 503, body: { error: 'overloaded' } });

      await chat({ temperature: 1.5 });

      expect(upstream.requests).toHaveLength(2);
      expect(upstream.lastRequest.body).toMatchObject({
        messages: [
          ...identityFor(CHAT_MODEL),
          { role: 'system', content: 'Be brief.' },
          { role: 'user', content: 'Hi' },
        ],
        temperature: 0,
      });
    });

    it('takes every rule for a parameter from the Route override when the override sets that parameter', async () => {
      await saveModelPolicy(chatModel.modelId, {
        forced: { temperature: 0.2 },
        caps: { maxOutputTokens: 4096 },
      });
      await saveRouteOverride({ defaults: { temperature: 0.7 } });

      await chat({ temperature: 1.5, max_tokens: 64_000 });

      expect(upstream.lastRequest.body).toMatchObject({ temperature: 1.5, max_tokens: 4096 });
    });

    it.each<[string, ParameterPolicy, object[]]>([
      ['an empty system prompt clears', { systemPrompt: '' }, [{ role: 'user', content: 'Hi' }]],
      [
        'no system prompt keeps',
        {},
        [
          { role: 'system', content: 'Model prompt' },
          { role: 'user', content: 'Hi' },
        ],
      ],
    ])("a Route override with %s the Model's system prompt", async (_case, override, sent) => {
      await saveModelPolicy(chatModel.modelId, { systemPrompt: 'Model prompt' });
      await saveRouteOverride(override);

      await chat({});

      expect(upstream.lastRequest.body).toMatchObject({
        messages: [...identityFor(CHAT_MODEL), ...sent],
      });
    });
  });
});
