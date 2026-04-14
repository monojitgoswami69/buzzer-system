/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_WS_URL_NEW?: string;
  readonly VITE_WS_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
