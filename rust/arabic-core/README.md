# arabic-core

Rust port of the hot path in `src/lib/pdf/arabic-bidi.ts` (`reorderVisualToLogicalArabic`), compiled to a
13 KB WebAssembly module with no imports. The PDF text layer loads it from `public/wasm/arabic_core.wasm`
and falls back to the TypeScript code for any line where Unicode NFKC could change the result, so output
is always identical. `tests/unit/arabic-wasm.test.ts` checks that on 20,000+ random lines.

About 1.8× faster than the TypeScript version on typical Arabic PDF lines.

## Rebuild

```bash
rustup target add wasm32-unknown-unknown
npm run build:wasm
```

`build:wasm` regenerates `src/table.rs` from the TypeScript map, builds, and copies the `.wasm` into `public/wasm/`.
