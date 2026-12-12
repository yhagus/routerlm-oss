import { rm } from 'node:fs/promises';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { relations } from '@/db/schemas/relations';
import { createEmptyDatabase, dropDatabase } from '@tests/support/isolated-database';
import { copyMigrationsBefore, MIGRATIONS_FOLDER } from '@tests/support/migrations';

const USER_OWNED_MIGRATION_SUFFIX = '_user_owned_routing_and_access';

describe('User-owned routing and access migration (e2e)', () => {
  const serverUrl = process.env.DATABASE_URL ?? '';
  let migrationsBefore: string;
  let databaseUrl: string;
  let pool: Pool;

  beforeAll(async () => {
    migrationsBefore = await copyMigrationsBefore(USER_OWNED_MIGRATION_SUFFIX);
    databaseUrl = await createEmptyDatabase(serverUrl, 'user_owned_routing');
    pool = new Pool({ connectionString: databaseUrl });
    await migrate(drizzle({ client: pool, relations }), { migrationsFolder: migrationsBefore });
  });

  afterAll(async () => {
    await pool.end();
    await dropDatabase(serverUrl, databaseUrl);
    await rm(migrationsBefore, { recursive: true, force: true });
  });

  it('gives existing routing and access records to the earliest Maintainer', async () => {
    await pool.query(
      `insert into users (email, password_hash, role, created_at) values
         ('tenant@example.com', 'hash', 'tenant', '2026-01-01'),
         ('late-maintainer@example.com', 'hash', 'maintainer', '2026-03-01'),
         ('first-maintainer@example.com', 'hash', 'maintainer', '2026-02-01')`,
    );
    await pool.query(
      `insert into providers (slug, name, endpoints, auth_style)
       values ('acme', 'Acme', '[]', 'bearer')`,
    );
    await pool.query(
      `insert into upstream_models (provider_id, upstream_model_id, context_size)
       select id, 'acme-large', 128000 from providers`,
    );
    await pool.query(`insert into models (name) values ('smart')`);
    await pool.query(`insert into model_groups (name, slug) values ('Fast', 'fast')`);
    await pool.query(
      `insert into routes (model_id, upstream_model_id)
       select models.id, upstream_models.id from models, upstream_models`,
    );
    await pool.query(
      `insert into integrations (name, key_id, hash, created_by_id)
       select 'Billing', 'billing', 'hash-billing', id from users where email = 'tenant@example.com'`,
    );
    await pool.query(
      `insert into api_keys (name, key_id, hash, created_by_id)
       select 'CI', 'ci', 'hash-ci', id from users where email = 'tenant@example.com'`,
    );

    await migrate(drizzle({ client: pool, relations }), { migrationsFolder: MIGRATIONS_FOLDER });

    const owners = await pool.query(
      `select 'models' as records, users.email from models join users on users.id = models.user_id
       union all select 'model_groups', users.email from model_groups join users on users.id = model_groups.user_id
       union all select 'routes', users.email from routes join users on users.id = routes.user_id
       union all select 'integrations', users.email from integrations join users on users.id = integrations.user_id
       union all select 'api_keys', users.email from api_keys join users on users.id = api_keys.user_id`,
    );
    expect(owners.rows).toEqual([
      { records: 'models', email: 'first-maintainer@example.com' },
      { records: 'model_groups', email: 'first-maintainer@example.com' },
      { records: 'routes', email: 'first-maintainer@example.com' },
      { records: 'integrations', email: 'first-maintainer@example.com' },
      { records: 'api_keys', email: 'first-maintainer@example.com' },
    ]);
  });
});
