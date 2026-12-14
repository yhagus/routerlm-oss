import type { Brand } from './users';

export function companyBody<T extends Brand>(values: T) {
  if (!values.brandLogo) return values;
  const [header, encoded] = values.brandLogo.split(',');
  if (!header || !encoded) throw new Error('Invalid logo');
  const type = header.slice(5).split(';')[0];
  const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
  const body = new FormData();
  for (const [key, value] of Object.entries(values)) {
    if (key !== 'brandLogo' && value != null) body.append(key, String(value));
  }
  body.append('brandLogo', new Blob([bytes], { type }), 'logo');
  return body;
}
