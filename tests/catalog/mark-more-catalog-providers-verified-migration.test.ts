import { rm } from 'node:fs/promises';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { relations } from '@/db/schemas/relations';
import { createEmptyDatabase, dropDatabase } from '@tests/support/isolated-database';
import { copyMigrationsBefore, MIGRATIONS_FOLDER } from '@tests/support/migrations';

const MIGRATION_SUFFIX = '_mark_more_catalog_providers_verified';
const CHECKED_ON = new Date('2026-11-28T00:00:00Z');
const NEWLY_VERIFIED = [
  'bitdeer-ai',
  'experiential-labs',
  'fireworks-ai',
  'openrouter',
  'orcarouter',
];

interface VerifiedRow {
  slug: string;
  verified: boolean;
  verified_at: Date | null;
}

describe('Mark more Catalog Providers Verified migration (e2e)', () => {
  const serverUrl = process.env.DATABASE_URL ?? '';
  let migrationsBefore: string;
  let databaseUrl: string;
  let pool: Pool;

  beforeAll(async () => {
    migrationsBefore = await copyMigrationsBefore(MIGRATION_SUFFIX);
  });

  beforeEach(async () => {
    databaseUrl = await createEmptyDatabase(serverUrl, 'mark_more_catalog_providers_verified');
    pool = new Pool({ connectionString: databaseUrl });
    await migrate(drizzle({ client: pool, relations }), { migrationsFolder: migrationsBefore });
  });

  afterEach(async () => {
    await pool.end();
    await dropDatabase(serverUrl, databaseUrl);
  });

  afterAll(async () => {
    await rm(migrationsBefore, { recursive: true, force: true });
  });

  async function insertProvider(
    slug: string,
    isFromCatalog: boolean,
    verifiedAt: Date | null = null,
  ): Promise<void> {
    await pool.query(
      `insert into providers (slug, name, endpoints, auth_style, is_from_catalog, verified, verified_at)
       values ($1, $1, '[]', 'bearer', $2, $3, $4)`,
      [slug, isFromCatalog, verifiedAt !== null, verifiedAt],
    );
  }

  async function migrateToLatest(): Promise<void> {
    await migrate(drizzle({ client: pool, relations }), { migrationsFolder: MIGRATIONS_FOLDER });
  }

  async function verifiedRows(): Promise<VerifiedRow[]> {
    const { rows } = await pool.query<VerifiedRow>(
      'select slug, verified, verified_at from providers order by slug',
    );
    return rows;
  }

  it('marks the five newly checked Catalog Providers Verified on the day their files were checked', async () => {
    for (const slug of NEWLY_VERIFIED) await insertProvider(slug, true);

    await migrateToLatest();

    expect(await verifiedRows()).toEqual(
      NEWLY_VERIFIED.map((slug) => ({ slug, verified: true, verified_at: CHECKED_ON })),
    );
  });

  it('leaves a Catalog Provider whose file still opts out Unverified', async () => {
    await insertProvider('tencent-tokenhub-intl', true);

    await migrateToLatest();

    expect(await verifiedRows()).toEqual([
      { slug: 'tencent-tokenhub-intl', verified: false, verified_at: null },
    ]);
  });

  it('keeps the date of a Catalog Provider that was already Verified', async () => {
    await insertProvider('openrouter', true, new Date('2026-11-27T00:00:00Z'));

    await migrateToLatest();

    expect(await verifiedRows()).toEqual([
      { slug: 'openrouter', verified: true, verified_at: new Date('2026-11-27T00:00:00Z') },
    ]);
  });

  it('leaves a Provider an operator created under a catalog slug Unverified', async () => {
    await insertProvider('openrouter', false);

    await migrateToLatest();

    expect(await verifiedRows()).toEqual([
      { slug: 'openrouter', verified: false, verified_at: null },
    ]);
  });
});
