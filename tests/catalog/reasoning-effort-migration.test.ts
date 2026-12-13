import { rm } from 'node:fs/promises';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { relations } from '@/db/schemas/relations';
import { createEmptyDatabase, dropDatabase } from '@tests/support/isolated-database';
import {
  copyMigrationsBefore,
  insertFixtureOwner,
  MIGRATIONS_FOLDER,
} from '@tests/support/migrations';

it('migrates legacy Model and Route efforts without changing other policy values or historical usage', async () => {
  const server = process.env.DATABASE_URL ?? '';
  const url = await createEmptyDatabase(server, 'efforts');
  const before = await copyMigrationsBefore('_reasoning_effort_levels');
  const pool = new Pool({ connectionString: url });
  try {
    const db = drizzle({ client: pool, relations });
    await migrate(db, { migrationsFolder: before });
    await insertFixtureOwner(pool);
    await pool.query(`
      insert into models (user_id,name,parameter_policy)
        select id,'smart','{"defaults":{"reasoningEffort":"none","temperature":0.5},"caps":{"reasoningEffort":"minimal"}}' from users;
      insert into providers (slug,name,endpoints,auth_style,quirks)
        values ('test','Test','[]','bearer','{"reasoningAsThinking":{"efforts":{"none":"low","minimal":"low","xhigh":"max"}}}');
      insert into upstream_models (provider_id,upstream_model_id) select id,'upstream' from providers where slug='test';
      insert into routes (user_id,model_id,upstream_model_id,parameter_policy_override)
        select m.user_id,m.id,u.id,'{"forced":{"reasoningEffort":"minimal"},"caps":{"reasoningEffort":"high"}}'
        from models m cross join upstream_models u;
      insert into usage_logs (created_at,user_id,client_protocol,is_streamed,http_status,request_bytes,response_bytes,duration_ms,attempt_count,reasoning_effort)
        select now(),id,'openai-chat',false,200,1,1,1,1,'minimal' from users;
    `);
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    const { rows } = await pool.query(`
      select parameter_policy,parameter_policy_override,quirks #> '{reasoningAsThinking,efforts}' as efforts,reasoning_effort
      from models cross join routes cross join providers cross join usage_logs where providers.slug='test'
    `);
    expect(rows).toEqual([
      {
        parameter_policy: { defaults: { temperature: 0.5 }, caps: { reasoningEffort: 'low' } },
        parameter_policy_override: {
          forced: { reasoningEffort: 'low' },
          caps: { reasoningEffort: 'high' },
        },
        efforts: { xhigh: 'max', max: 'max' },
        reasoning_effort: 'minimal',
      },
    ]);
  } finally {
    await pool.end();
    await dropDatabase(server, url);
    await rm(before, { recursive: true, force: true });
  }
});
