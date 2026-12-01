import { applyMigrations, localPlatform } from './db';

const platform = await localPlatform();
try {
  await applyMigrations(platform.env.DB);
  console.log('Local archive database initialized.');
} finally {
  await platform.dispose();
}
