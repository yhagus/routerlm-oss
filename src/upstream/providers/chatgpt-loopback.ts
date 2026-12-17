import { createServer, type Server } from 'node:http';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { FinishOauthSignInCommand } from '@/upstream/commands/impl/finish-oauth-sign-in.command';

const LOOPBACK = '127.0.0.1';
const CALLBACK = '/auth/callback';
const LIFETIME_MS = 600_000;

@Injectable()
export class ChatGptLoopback implements OnModuleDestroy {
  private readonly listeners = new Map<string, Server>();

  constructor(private readonly commands: CommandBus) {}

  async open(signInId: string, userId: string): Promise<string> {
    const server = createServer((request, response) => {
      response.setHeader('cache-control', 'no-store');
      response.setHeader('referrer-policy', 'no-referrer');
      response.setHeader('content-type', 'text/plain; charset=utf-8');
      if (
        request.method !== 'GET' ||
        request.headers.host !== address ||
        !request.url?.startsWith(CALLBACK + '?')
      ) {
        response.writeHead(404).end();
        return;
      }
      const callbackUrl = 'http://' + address + request.url;
      void this.commands.execute(new FinishOauthSignInCommand(signInId, userId, callbackUrl)).then(
        () => {
          response.end('Return to RouterLM to see the sign-in result. You can close this tab.');
          this.close(signInId);
        },
        () => {
          response
            .writeHead(400)
            .end('Could not complete this sign-in. Return to RouterLM and try again.');
        },
      );
    });
    let address: string;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, LOOPBACK, resolve);
    });
    const bound = server.address();
    if (!bound || typeof bound === 'string') throw new Error('No loopback port available');
    address = LOOPBACK + ':' + bound.port;
    this.listeners.set(signInId, server);
    const timer = setTimeout(() => this.close(signInId), LIFETIME_MS);
    timer.unref();
    server.once('close', () => clearTimeout(timer));
    return 'http://' + address + CALLBACK;
  }

  close(signInId: string) {
    this.listeners.get(signInId)?.close();
    this.listeners.delete(signInId);
  }

  onModuleDestroy() {
    for (const id of this.listeners.keys()) this.close(id);
  }
}
