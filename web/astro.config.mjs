import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
export default defineConfig({
  site: 'https://today-closed.sung2011103.workers.dev',
  output: 'server',
  trailingSlash: 'never',
  adapter: cloudflare({ platformProxy: { enabled: false }, imageService: 'passthrough' }),
  build: { format: 'file' },
});
