import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { INestApplicationContext } from '@nestjs/common';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { WorkerModule } from '@/worker.module';
import { portOf } from './port-of';

export const CHAT_ENGINE_START_LIMIT_MS = 600_000;

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const MANIFEST = `${REPO_ROOT}chat-engine/Cargo.toml`;
const BINARY = `${REPO_ROOT}chat-engine/target/debug/chat-engine`;
const LOG_FILTER = 'chat_engine=debug';
const ANSWER_LIMIT_MS = 10_000;
const STOP_LIMIT_MS = 5000;
const POLL_INTERVAL_MS = 50;

export type ChatEngineHealth =
  | { status: 'ok'; publishedAt: string }
  | { status: 'not-ready'; publishedAt?: undefined };

export interface ChatEngine {
  baseUrl: string;
  health(): Promise<ChatEngineHealth>;
  output(): string;
  stop(): Promise<void>;
}

export interface ChatEngineOptions {
  snapshotReloadIntervalMs?: number;
}

export async function startChatEngine(
  app: NestNodeApplication,
  { snapshotReloadIntervalMs }: ChatEngineOptions = {},
): Promise<ChatEngine> {
  await buildChatEngine();
  const internalApiUrl = await listeningUrlOf(app);
  const port = await freePort();
  const engineProcess = spawn(BINARY, [], {
    env: {
      PATH: process.env.PATH,
      RUST_LOG: LOG_FILTER,
      REDIS_URL: requireEnv('REDIS_URL'),
      ENCRYPTION_KEY: requireEnv('ENCRYPTION_KEY'),
      CHAT_ENGINE_INTERNAL_API_URL: internalApiUrl,
      PORT: String(port),
      ...(process.env.TRUST_PROXY === undefined ? {} : { TRUST_PROXY: process.env.TRUST_PROXY }),
      ...(snapshotReloadIntervalMs === undefined
        ? {}
        : { SNAPSHOT_RELOAD_INTERVAL_MS: String(snapshotReloadIntervalMs) }),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  engineProcess.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  engineProcess.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
  const killOnExit = (): void => {
    engineProcess.kill('SIGKILL');
  };
  process.once('exit', killOnExit);

  const engine: ChatEngine = {
    baseUrl: `http://127.0.0.1:${port}`,
    health: () => healthOf(`http://127.0.0.1:${port}`),
    output: () => output,
    stop: async () => {
      process.off('exit', killOnExit);
      await stopProcess(engineProcess);
    },
  };
  try {
    await waitUntilAnswering(engine, engineProcess);
  } catch (error) {
    await engine.stop();
    throw new Error(`${String(error)}\nChat engine output:\n${output}`, { cause: error });
  }
  return engine;
}

export async function startQueueWorker(): Promise<INestApplicationContext> {
  const workerModule = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
  return workerModule.init();
}

async function buildChatEngine(): Promise<void> {
  const cargo = spawn('cargo', ['build', '--quiet', '--manifest-path', MANIFEST], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let errors = '';
  cargo.stderr.on('data', (chunk: Buffer) => (errors += chunk.toString()));
  const [exitCode] = await once(cargo, 'close');
  if (exitCode !== 0) {
    throw new Error(`cargo build of the chat engine failed (exit ${String(exitCode)}):\n${errors}`);
  }
}

export async function listeningUrlOf(app: NestNodeApplication): Promise<string> {
  const server = app.getHttpServer();
  const address = server.address() ?? (await app.listen(0, '127.0.0.1')).address();
  return `http://127.0.0.1:${portOf(address)}`;
}

function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = portOf(server.address());
      server.close(() => resolvePort(port));
    });
  });
}

async function healthOf(baseUrl: string): Promise<ChatEngineHealth> {
  const response = await fetch(`${baseUrl}/health`);
  const body: unknown = await response.json();
  if (isHealth(body)) return body;
  throw new Error(`The chat engine answered /health with ${response.status}: ${String(body)}`);
}

function isHealth(value: unknown): value is ChatEngineHealth {
  return (
    typeof value === 'object' &&
    value !== null &&
    'status' in value &&
    (value.status === 'ok' || value.status === 'not-ready')
  );
}

async function waitUntilAnswering(engine: ChatEngine, engineProcess: ChildProcess): Promise<void> {
  const deadline = Date.now() + ANSWER_LIMIT_MS;
  for (;;) {
    if (engineProcess.exitCode !== null) {
      throw new Error(`The chat engine exited with code ${engineProcess.exitCode} at startup`);
    }
    try {
      await engine.health();
      return;
    } catch (error) {
      if (Date.now() > deadline) {
        throw new Error('The chat engine did not answer /health in time', { cause: error });
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
  }
}

async function stopProcess(engineProcess: ChildProcess): Promise<void> {
  if (engineProcess.exitCode !== null || engineProcess.signalCode !== null) return;
  const exited = once(engineProcess, 'exit');
  engineProcess.kill('SIGTERM');
  const forceKill = setTimeout(() => engineProcess.kill('SIGKILL'), STOP_LIMIT_MS);
  await exited;
  clearTimeout(forceKill);
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set; vitest.config.ts sets it for feature tests`);
  return value;
}
