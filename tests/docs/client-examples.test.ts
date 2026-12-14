import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';
import type { Database } from '@/db/schemas/relations';
import { GATEWAY_ERROR_CODES } from '@/db/schemas';
import { GATEWAY_ERROR_STATUS } from '@/inference/models/gateway-error';
import {
  type CodeBlock,
  codeBlocksOf,
  type DocsPage,
  DOCS_API_KEY_RECORD_ID,
  DOCS_API_KEY_VARIABLE,
  DOCS_BASE_URL,
  DOCS_CONTROL_PLANE_URL,
  DOCS_CUSTOMER_ID,
  DOCS_INTEGRATION_SECRET_VARIABLE,
  DOCS_MODEL_NAME,
  parseCurl,
  unexpectedProviderNames,
  readDocsPages,
  SDK_OWNERS,
} from '@tests/support/docs-examples';
import { httpControlPlaneClient } from '@tests/support/control-plane-client';
import { FakeUpstream, openAiChatFixture } from '@tests/support/fake-upstream';
import { insertApiKey, insertOpenAiChatModel } from '@tests/support/inference';
import { createIntegration } from '@tests/support/integrations';
import { type ChatClient, startChatClient } from '@tests/support/chat-client';
import { portOf } from '@tests/support/port-of';
import { createTestApp, setUpFirstUser } from '@tests/support/test-app';
import { deleteAllUpstreamData } from '@tests/support/upstream';

const pages = readDocsPages();
const codeBlocks = pages.flatMap(codeBlocksOf);
const curlExamples = codeBlocks.filter((block) => block.language === 'bash');
const isControlPlaneExample = (block: CodeBlock) => block.code.includes(DOCS_CONTROL_PLANE_URL);
const inferenceCurlExamples = curlExamples.filter((block) => !isControlPlaneExample(block));
const controlPlaneCurlExamples = curlExamples.filter(isControlPlaneExample);
const sdkExamples = codeBlocks.filter((block) => block.language === 'ts');

const UNKNOWN_MODEL_NAME = 'unknown-model';
const OPERATOR = { email: 'operator@example.com', password: "operator's password" };

const SNIPPET_DIRECTORY = new URL(`./.docs-examples/${process.pid}/`, import.meta.url);

function errorsPage(): DocsPage {
  const page = pages.find(({ fileName }) => fileName.endsWith('errors.md'));
  if (!page) throw new Error('The docs have no errors page');
  return page;
}

function nameOf(block: CodeBlock): string {
  return `${block.fileName} example ${block.position}`;
}

function replyFor(upstream: FakeUpstream, block: CodeBlock): void {
  if (/stream/.test(block.code)) {
    upstream.reply({ kind: 'stream', events: openAiChatFixture('upstream-stream-tool-call.sse') });
  } else {
    upstream.reply({
      kind: 'json',
      status: 200,
      body: JSON.parse(openAiChatFixture('upstream-response-tool-call.json')),
    });
  }
}

describe('Client documentation (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let upstream: FakeUpstream;
  let apiKey: string;
  let gatewayUrl: string;
  let chatClient: ChatClient;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    upstream = await FakeUpstream.start();
    const server = await app.listen(0, '127.0.0.1');
    gatewayUrl = `http://127.0.0.1:${portOf(server.address())}`;
    chatClient = await startChatClient(app);
    mkdirSync(SNIPPET_DIRECTORY, { recursive: true });
  });

  beforeEach(async () => {
    upstream.reset();
    await deleteAllUpstreamData(app);
    await insertOpenAiChatModel(app, db, { modelName: DOCS_MODEL_NAME, baseUrl: upstream.baseUrl });
    ({ key: apiKey } = await insertApiKey(app, db));
  });

  afterAll(async () => {
    rmSync(SNIPPET_DIRECTORY, { recursive: true, force: true });
    await upstream.close();
    await chatClient.stop();
    await app.close();
  });

  it('has curl and SDK examples to run', () => {
    expect(inferenceCurlExamples.length).toBeGreaterThan(0);
    expect(controlPlaneCurlExamples.length).toBeGreaterThan(0);
    expect(sdkExamples.length).toBeGreaterThan(0);
  });

  it.each(inferenceCurlExamples.map((block) => [nameOf(block), block] as const))(
    '%s works as written',
    async (_name, block) => {
      replyFor(upstream, block);
      const curl = parseCurl(block.code, { [DOCS_API_KEY_VARIABLE]: apiKey });

      const response = await fetch(curl.url.replace(DOCS_BASE_URL, gatewayUrl), {
        method: curl.method,
        headers: curl.headers,
        body: curl.body,
      });
      const text = await response.text();

      expect({ status: response.status, text }).toMatchObject({ status: 200 });
      expect(text).not.toMatch(/event: error|"error":\{/);
    },
  );

  describe('control plane examples', () => {
    let integrationSecret: string;
    let apiKeyRecordId: string;

    beforeEach(async () => {
      const cookie = await setUpFirstUser(app, OPERATOR);
      ({ secret: integrationSecret } = await createIntegration(app, cookie));
      const issued = await httpControlPlaneClient(app).createKey(integrationSecret, {
        customerId: DOCS_CUSTOMER_ID,
      });
      if (!issued.ok) throw new Error(`createKey failed with ${issued.code}`);
      apiKeyRecordId = issued.body.apiKey.id;
    });

    it.each(controlPlaneCurlExamples.map((block) => [nameOf(block), block] as const))(
      '%s works as written',
      async (_name, block) => {
        const curl = parseCurl(block.code, {
          [DOCS_INTEGRATION_SECRET_VARIABLE]: integrationSecret,
        });
        const url = curl.url
          .replace(DOCS_BASE_URL, gatewayUrl)
          .replace(DOCS_API_KEY_RECORD_ID, apiKeyRecordId);

        const response = await fetch(url, {
          method: curl.method,
          headers: curl.headers,
          body: curl.body,
        });

        expect({
          ok: response.ok,
          status: response.status,
          text: await response.text(),
        }).toMatchObject({ ok: true });
      },
    );
  });

  it.each(sdkExamples.map((block) => [nameOf(block), block] as const))(
    '%s works as written',
    async (_name, block) => {
      replyFor(upstream, block);
      vi.stubEnv(DOCS_API_KEY_VARIABLE, apiKey);
      vi.spyOn(console, 'log').mockImplementation(() => undefined);
      vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      const file = new URL(`${block.fileName}-${block.position}.ts`, SNIPPET_DIRECTORY);
      writeFileSync(file, block.code.replaceAll(DOCS_BASE_URL, gatewayUrl));

      try {
        await import(fileURLToPath(file));
      } finally {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
      }
    },
  );

  it('lists every error code with its HTTP status', () => {
    const tableRows = GATEWAY_ERROR_CODES.map((code) =>
      errorsPage().markdown.includes(`| ${GATEWAY_ERROR_STATUS[code]} | \`${code}\` |`),
    );

    expect(tableRows).toEqual(GATEWAY_ERROR_CODES.map(() => true));
  });

  it('shows the error envelopes each Protocol actually returns', async () => {
    const [chatEnvelope, messagesEnvelope] = codeBlocksOf(errorsPage())
      .filter((block) => block.language === 'json')
      .map((block): unknown => JSON.parse(block.code));
    const unknownModelRequest = (path: string) =>
      fetch(`${chatClient.baseUrl}${path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: UNKNOWN_MODEL_NAME,
          max_tokens: 1024,
          messages: [{ role: 'user', content: 'Hello' }],
        }),
      });

    const chatResponse = await unknownModelRequest('/v1/chat/completions');
    const messagesResponse = await unknownModelRequest('/v1/messages');

    expect(await chatResponse.json()).toEqual(chatEnvelope);
    expect(await messagesResponse.json()).toEqual(messagesEnvelope);
  });

  it('names no Provider, beyond the one a Providers page is about', async () => {
    const providerNames = (await loadCatalog(CATALOG_DIRECTORY)).map((provider) => provider.name);
    const namesInCode = providerNames.filter((name) => !SDK_OWNERS.includes(name));

    const named = pages.flatMap((page) => {
      const code = codeBlocksOf(page)
        .map((block) => block.code)
        .join('\n')
        .toLowerCase();
      const namedInProse = unexpectedProviderNames(page, providerNames);
      const namedInCode = namesInCode.filter((name) => code.includes(name.toLowerCase()));
      return [...namedInProse, ...namedInCode].map((name) => `${page.fileName}: ${name}`);
    });

    expect(named).toEqual([]);
  });
});
