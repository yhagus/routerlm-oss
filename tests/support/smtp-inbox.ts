import { createServer } from 'node:net';
import { createInterface } from 'node:readline';
import { portOf } from './port-of';

export async function smtpInbox() {
  const messages: string[] = [];
  const server = createServer((socket) => {
    socket.on('error', () => socket.destroy());
    let data: string[] | undefined;
    socket.write('220 localhost SMTP ready\r\n');
    createInterface({ input: socket, crlfDelay: Infinity }).on('line', (line) => {
      if (data) {
        if (line !== '.') {
          data.push(line);
          return;
        }
        messages.push(data.join('\r\n'));
        data = undefined;
      } else if (line.startsWith('EHLO')) {
        socket.write('250-localhost\r\n250 8BITMIME\r\n');
        return;
      } else if (line === 'DATA') {
        data = [];
        socket.write('354 Send message\r\n');
        return;
      } else if (line === 'QUIT') {
        socket.end('221 Bye\r\n');
        return;
      }
      socket.write('250 OK\r\n');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: portOf(server.address()), messages, close: () => server.close() };
}

export function tokenFrom(message: string, route: string) {
  const decoded = message
    .split(/\r\n--/)
    .map((part) => {
      if (!/Content-Transfer-Encoding: base64/i.test(part)) return part;
      return Buffer.from(part.split('\r\n\r\n').at(-1) ?? '', 'base64').toString();
    })
    .join('\n')
    .replaceAll('=\r\n', '')
    .replaceAll('=3D', '=');
  const token = decoded.split(route + '?token=')[1]?.match(/^[\w-]+/)?.[0];
  if (!token) throw new Error('Missing ' + route + ' link in email');
  return token;
}
