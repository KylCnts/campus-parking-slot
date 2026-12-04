import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

// Generates the PWA icons in public/ from the app logo: npx pwa-assets-generator
// The maskable and Apple icons get a full blue background so Android and iOS never add a white frame.
export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, padding: 0.3, resizeOptions: { background: '#2563eb' } },
    apple: { ...minimal2023Preset.apple, padding: 0.3, resizeOptions: { background: '#2563eb' } },
  },
  images: ['public/favicon.svg'],
})
