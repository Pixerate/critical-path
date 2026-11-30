import node from "@apphosting/astro-adapter";
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import tailwindcss from '@tailwindcss/vite';
import svelte from '@astrojs/svelte';

// https://astro.build/config
export default defineConfig({
  site: process.env.DOCS_SITE_URL || 'https://criticalpath.uchiage.app',
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  vite: {
    plugins: [tailwindcss()],
  },
  integrations: [
    starlight({
      title: 'Critical Path',
      description: 'The Headless Project Management Engine for Modern Web Applications',
      logo: {
        src: './src/assets/logo.svg',
        replacesTitle: false,
      },
      social: [
        { icon: 'github', label: 'GitHub', href: 'https://github.com/Pixerate/Critical-Path' },
      ],
      customCss: ['./src/styles/custom.css'],
      head: [
        {
          tag: 'script',
          attrs: {
            async: true,
            src: `https://www.googletagmanager.com/gtag/js?id=${process.env.PUBLIC_GA_MEASUREMENT_ID || 'G-XF2M2Z6EV0'}`,
          },
        },
        {
          tag: 'script',
          content: `window.dataLayer = window.dataLayer || [];function gtag(){dataLayer.push(arguments);}gtag('js', new Date());gtag('config', '${process.env.PUBLIC_GA_MEASUREMENT_ID || 'G-XF2M2Z6EV0'}');`,
        },
      ],
      components: {
        Hero: './src/components/StarlightHeroOverride.astro',
        ThemeSelect: './src/components/ThemeSelectOverride.astro',
      },
      sidebar: [
        {
          label: 'Start Here',
          items: [{ autogenerate: { directory: 'getting-started' } }],
        },
        {
          label: 'Core Engine',
          items: [{ autogenerate: { directory: 'core' } }],
        },
        {
          label: 'Storage Adapters',
          items: [{ autogenerate: { directory: 'storage' } }],
        },
        {
          label: 'Framework Adapters',
          items: [{ autogenerate: { directory: 'frameworks' } }],
        },
        {
          label: 'Frontend UI Libraries',
          items: [{ autogenerate: { directory: 'ui' } }],
        },
        {
          label: 'Plugins & Extensibility',
          items: [{ autogenerate: { directory: 'plugins' } }],
        },
        {
          label: 'Model Context Protocol (MCP)',
          items: [{ autogenerate: { directory: 'mcp' } }],
        },
        {
          label: 'Reference & AI',
          items: [{ autogenerate: { directory: 'reference' } }],
        },
      ],
    }),
    svelte(),
  ],
});
