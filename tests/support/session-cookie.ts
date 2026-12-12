import type { Response } from 'supertest';

export function sessionCookieOf(response: Response): string {
  const setCookie = response.get('Set-Cookie') ?? [];
  const sessionCookie = setCookie.find((cookie) => cookie.startsWith('__Host-sid='));
  if (!sessionCookie) {
    throw new Error(`Expected a session cookie, got: ${setCookie.join('; ')}`);
  }
  return sessionCookie.split(';')[0];
}
