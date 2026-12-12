import tailwindcss from '@tailwindcss/vite';
import type { NuxtPage } from 'nuxt/schema';
import packageJson from './package.json';
import { WORKSPACE_PAGE_PATHS, WORKSPACE_ROUTE_PARAM } from './app/lib/workspaceScope';

const isDocsSite = process.env.ROUTERLM_WEB_TARGET === 'docs';

const DOCS_SITE_PATHS: Record<string, string> = {
  '/docs/:slug(.*)*': '/:slug(.*)*',
  '/id/docs/:slug(.*)*': '/id/:slug(.*)*',
};

function keepOnlyDocsPages(pages: NuxtPage[]): void {
  const docsPages = pages.flatMap((page) => {
    const sitePath = DOCS_SITE_PATHS[page.path];
    return sitePath ? [{ ...page, path: sitePath }] : [];
  });
  pages.splice(0, pages.length, ...docsPages);
}

const WORKSPACE_PARENT_PATH = `/users/:${WORKSPACE_ROUTE_PARAM}()`;
const workspacePagePaths: ReadonlySet<string> = new Set(WORKSPACE_PAGE_PATHS);

function nestWorkspacePagesUnderUsers(pages: NuxtPage[]): void {
  const parent = pages.find((page) => page.path === WORKSPACE_PARENT_PATH);
  if (!parent) throw new Error(`Missing the ${WORKSPACE_PARENT_PATH} page`);
  const workspacePages = pages.filter((page) => workspacePagePaths.has(page.path));
  parent.name = undefined;
  parent.children = workspacePages.map((page) => ({
    ...page,
    name: `workspace-${page.name ?? page.path}`,
    path: page.path.slice(1),
  }));
}

const themeBootScript = `(function(){try{var t=localStorage.getItem("routerlm-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}})()`;

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  ssr: false,
  modules: ['@nuxt/content'],
  components: [{ path: '~/components', ignore: ['ui/**', 'ai-elements/**', 'content/**'] }],
  content: {
    experimental: { sqliteConnector: 'native' },
    build: { markdown: { highlight: false } },
  },
  runtimeConfig: {
    backendUrl: 'http://localhost:3000',
    public: {
      gatewayUrl: '',
      appVersion: packageJson.version,
      isDocsSite,
      docsUrl: '',
    },
  },
  routeRules: isDocsSite
    ? {}
    : {
        '/doc': { redirect: '/docs' },
        '/doc/**': { redirect: '/docs/**' },
      },
  hooks: {
    'pages:extend'(pages) {
      if (isDocsSite) keepOnlyDocsPages(pages);
      else nestWorkspacePagesUnderUsers(pages);
    },
  },
  css: ['@fontsource-variable/plus-jakarta-sans', '~/assets/css/main.css'],
  vite: { plugins: [tailwindcss()] },
  app: {
    pageTransition: { name: 'page', mode: 'out-in' },
    layoutTransition: { name: 'layout', mode: 'out-in' },
    head: {
      title: 'RouterLM',
      htmlAttrs: { lang: 'en' },
      meta: [{ name: 'color-scheme', content: 'light dark' }],
      link: [
        { rel: 'icon', href: '/favicon.ico', sizes: '48x48' },
        { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      ],
      script: [{ innerHTML: themeBootScript, tagPosition: 'head' }],
    },
  },
});
