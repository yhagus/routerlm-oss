import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const MANIFEST = `${REPO_ROOT}chat-engine/Cargo.toml`;

export const CHAT_ENGINE_BINARY = `${REPO_ROOT}chat-engine/target/debug/chat-engine`;

export async function buildChatEngine(): Promise<void> {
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
