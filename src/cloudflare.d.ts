/**
 * Tipos mínimos de los bindings del Worker (wrangler.jsonc).
 * No se incluyen @cloudflare/workers-types enteros porque chocan con los tipos DOM
 * de los scripts de cliente que comparten este tsconfig.
 */
declare module 'cloudflare:workers' {
  interface R2PutOptions {
    httpMetadata?: { contentType?: string; cacheControl?: string };
    customMetadata?: Record<string, string>;
  }
  /** Subconjunto de R2Bucket que usa NipoMapa. */
  export interface ImagesBucket {
    get(key: string): Promise<{ body: ReadableStream; httpEtag: string } | null>;
    put(key: string, value: ArrayBuffer | Uint8Array | ReadableStream, options?: R2PutOptions): Promise<unknown>;
    delete(key: string | string[]): Promise<void>;
  }
  /** Mantiene vivo el Worker hasta que termine `promise` (tras enviar la respuesta). */
  export function waitUntil(promise: Promise<unknown>): void;
  export const env: {
    /** Bucket R2 «nipomapa-images». */
    IMAGES?: ImagesBucket;
  };
}

/** Módulo WebAssembly ya compilado (import 'x.wasm?module', resvg para las tarjetas OG). */
declare module '*.wasm?module' {
  const module: WebAssembly.Module;
  export default module;
}
