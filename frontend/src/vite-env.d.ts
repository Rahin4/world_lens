/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** API origin from site.config.json, injected by vite.config.ts at build time. */
declare const __API_BASE__: string;
