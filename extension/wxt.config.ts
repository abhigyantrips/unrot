import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'Unrot',
    description: 'Save Instagram posts and reels straight to your Unrot archive.',
    permissions: ['storage', 'activeTab'],
    host_permissions: [
      '*://*.instagram.com/*',
      '*://*.cdninstagram.com/*',
      '*://*.fbcdn.net/*',
      'https://*/*',
      'http://127.0.0.1/*',
      'http://localhost/*',
    ],
    browser_specific_settings: {
      gecko: {
        id: 'unrot@abhi.now',
        strict_min_version: '121.0',
        data_collection_permissions: {
          required: ['none'],
        },
      },
    },
  },
});
