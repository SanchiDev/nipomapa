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
    put(key: string, value: ArrayBuffer | Uint8Array | ReadableStream, options?: R2PutOptions): Promise<unknown>;
    delete(key: string | string[]): Promise<void>;
  }
  export const env: {
    /** Bucket R2 «nipomapa-images». */
    IMAGES?: ImagesBucket;
  };
}
