/**
 * Everything the kernel may use from its host, and nothing else.
 *
 * The kernel compiles without Bun's or Node's types (`"types": []` in `tsconfig.json`), so
 * `fetch`, `process`, `Bun`, `console`, timers and every other host API are compile errors in
 * `src/`. Its functions can only compute: the Lean model in `proofs/` assumes they are
 * deterministic, and the type checker keeps them that way. Adding a declaration here widens
 * that boundary and needs a reason in this comment. Clock and randomness globals come with the
 * language itself, so `test/purity.test.ts` refuses those instead.
 */

declare module "node:crypto" {
  export interface Hash {
    update(data: Uint8Array): Hash;
    digest(encoding: "hex"): string;
  }
  /** SHA-256 for canonical content hashes (`src/canonical.ts`). */
  export function createHash(algorithm: "sha256"): Hash;
}

/** UTF-8 bytes of canonical text and byte limits (`src/canonical.ts`, `src/codec.ts`). */
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}
