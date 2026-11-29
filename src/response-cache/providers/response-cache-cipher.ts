import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import type { FactoryProvider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@/config/schemas/env.schema';

const HASH = 'sha256';
const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const NO_SALT = Buffer.alloc(0);
const LOOKUP_LABEL = 'routerlm:response-cache:lookup';
const CONTENT_LABEL = 'routerlm:response-cache:content';

export class ResponseCacheCipher {
  private readonly lookupSecret: Buffer;

  constructor(encryptionKeyBase64: string) {
    this.lookupSecret = derivedKey(Buffer.from(encryptionKeyBase64, 'base64'), LOOKUP_LABEL);
  }

  private contentKeyOf(material: Buffer): Buffer {
    return derivedKey(material, CONTENT_LABEL, this.lookupSecret);
  }

  entryIdOf(material: Buffer): string {
    return createHmac(HASH, this.lookupSecret).update(material).digest('base64url');
  }

  seal(material: Buffer, plaintext: Buffer): Buffer {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.contentKeyOf(material), iv, {
      authTagLength: AUTH_TAG_BYTES,
    });
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
  }

  open(material: Buffer, sealed: Buffer): Buffer | null {
    if (sealed.length < IV_BYTES + AUTH_TAG_BYTES) {
      return null;
    }
    const iv = sealed.subarray(0, IV_BYTES);
    const authTag = sealed.subarray(IV_BYTES, IV_BYTES + AUTH_TAG_BYTES);
    const ciphertext = sealed.subarray(IV_BYTES + AUTH_TAG_BYTES);
    const decipher = createDecipheriv(ALGORITHM, this.contentKeyOf(material), iv, {
      authTagLength: AUTH_TAG_BYTES,
    });
    decipher.setAuthTag(authTag);
    try {
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch {
      return null;
    }
  }
}

function derivedKey(inputKey: Buffer, label: string, salt: Buffer = NO_SALT): Buffer {
  return Buffer.from(hkdfSync(HASH, inputKey, salt, label, KEY_BYTES));
}

export const responseCacheCipherProvider: FactoryProvider<ResponseCacheCipher> = {
  provide: ResponseCacheCipher,
  inject: [ConfigService],
  useFactory: (config: ConfigService<Env, true>) =>
    new ResponseCacheCipher(config.get('ENCRYPTION_KEY', { infer: true })),
};
