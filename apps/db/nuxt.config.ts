import tailwindcss from '@tailwindcss/vite'
import Icons from 'unplugin-icons/vite'

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  devtools: { enabled: true },
  css: ['~/assets/css/main.css'],
  modules: [
    '@vueuse/nuxt',
    ['unplugin-icons/nuxt', {}],
    '@nuxt/test-utils/module',
    'shadcn-nuxt',
  ],
  shadcn: {
    prefix: 'Ui',
    componentDir: './app/components/ui',
  },
  components: [
    { path: '~/components', pathPrefix: false },
  ],
  vite: {
    plugins: [
      Icons(),
      tailwindcss(),
    ],
    server: {
      // Vite blocks non-localhost Host headers; allow tailnet + mDNS names.
      allowedHosts: ['.ts.net', '.local'],
    },
  },
  runtimeConfig: {
    databaseUrl: '', // Server-only, set via NUXT_DATABASE_URL env var
    public: {
      isReadOnly: true, // Overridden via NUXT_PUBLIC_IS_READ_ONLY; false when --allow-write is passed
    },
  },
  nitro: {
    preset: 'node-server',
    experimental: {
      database: true,
    },
  },
  compatibilityDate: '2025-05-14',
})