// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import tailwindcss from '@tailwindcss/vite';

// https://astro.build/config
export default defineConfig({
  site: 'https://unrot.abhi.now',
  output: 'server',
  session: false,
  security: { checkOrigin: false },
  adapter: cloudflare({
    imageService: 'passthrough',
    configPath: 'wrangler.jsonc',
    remoteBindings: false,
  }),
  server: { host: '127.0.0.1' },

  vite: {
    plugins: [tailwindcss()]
  }
});
