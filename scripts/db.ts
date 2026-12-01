import { getPlatformProxy } from 'wrangler';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Bindings } from '../src/lib/types';

export const LOCAL_STATE = '.wrangler/state/v3';

export async function localPlatform(persist: string | false = LOCAL_STATE) {
  return getPlatformProxy<Bindings>({
    configPath: 'wrangler.jsonc',
    remoteBindings: false,
    persist: persist === false ? false : { path: persist },
  });
}

export async function applyMigrations(db: D1Database) {
  const files = (await readdir('migrations')).filter(f => f.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = await readFile(join('migrations', file), 'utf8');
    const statements = sql
      .split(';')
      .map(s => s.trim())
      .filter(Boolean)
      .map(s => db.prepare(s));
    if (statements.length) await db.batch(statements);
  }
}
