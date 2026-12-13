import { rm } from 'node:fs/promises';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { relations } from '@/db/schemas/relations';
import { createEmptyDatabase, dropDatabase } from '@tests/support/isolated-database';
import { copyMigrationsBefore, MIGRATIONS_FOLDER } from '@tests/support/migrations';

const PERSONA_MIGRATION_SUFFIX = '_model_persona_enabled';

describe('Default persona migration (e2e)', () => {
  const serverUrl = process.env.DATABASE_URL ?? '';
  let migrationsBefore: string;
  let databaseUrl: string;
  let pool: Pool;

  beforeAll(async () => {
    migrationsBefore = await copyMigrationsBefore(PERSONA_MIGRATION_SUFFIX);
    databaseUrl = await createEmptyDatabase(serverUrl, 'model_persona');
    pool = new Pool({ connectionString: databaseUrl });
    await migrate(drizzle({ client: pool, relations }), { migrationsFolder: migrationsBefore });
  });

  afterAll(async () => {
    await pool.end();
    await dropDatabase(serverUrl, databaseUrl);
    await rm(migrationsBefore, { recursive: true, force: true });
  });

  it('keeps legacy Models, memberships and both prompt layers intact', async () => {
    await pool.query(`
      insert into users (email, password_hash, role) values ('ops@example.com','hash','maintainer');
      insert into providers (slug,name,endpoints,auth_style) values ('acme','Acme','[]','bearer');
      insert into upstream_models (provider_id, upstream_model_id, context_size)
        select id, 'acme-large', 128000 from providers;
      insert into models (user_id,name,kind,is_enabled,parameter_policy)
        select id, 'atlas','chat',false,'{"systemPrompt":"Model"}' from users;
      insert into models (user_id,name,kind)
        select id,'legacy','chat' from users union all select id,'paint','image' from users;
      insert into model_groups (user_id,name,slug) select id,'Fast','fast' from users;
      insert into model_group_members (model_id,model_group_id)
        select models.id, model_groups.id from models,model_groups where models.name='atlas';
      insert into routes (user_id,model_id,upstream_model_id,parameter_policy_override)
        select models.user_id, models.id, upstream_models.id, '{"systemPrompt":"Route"}'
        from models,upstream_models where models.name='atlas';
    `);
    await migrate(drizzle({ client: pool, relations }), { migrationsFolder: MIGRATIONS_FOLDER });
    const result = await pool.query(`
      select m.name, m.persona_enabled, m.is_enabled, g.slug,
        m.parameter_policy->>'systemPrompt' as policy,
        r.parameter_policy_override->>'systemPrompt' as override
      from models m left join model_group_members gm on gm.model_id=m.id
      left join model_groups g on g.id=gm.model_group_id
      left join routes r on r.model_id=m.id order by m.name
    `);
    expect(result.rows).toEqual([
      {
        name: 'atlas',
        persona_enabled: true,
        is_enabled: false,
        slug: 'fast',
        policy: 'Model',
        override: 'Route',
      },
      {
        name: 'legacy',
        persona_enabled: true,
        is_enabled: true,
        slug: null,
        policy: null,
        override: null,
      },
      {
        name: 'paint',
        persona_enabled: false,
        is_enabled: true,
        slug: null,
        policy: null,
        override: null,
      },
    ]);
  });
});
