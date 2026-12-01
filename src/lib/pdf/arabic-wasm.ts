// Loads the Rust/WebAssembly Arabic fast path (rust/arabic-core) and plugs it into arabic-bidi.
// Until it loads, or for lines it can't guarantee identical output on, the TypeScript code runs.

interface Exports { memory: WebAssembly.Memory; input_ptr(): number; output_ptr(): number; capacity(): number; reorder(len: number): number }

export function makeReorder(exports: Exports) {
  const cap = exports.capacity();
  return (text: string): string | null => {
    const len = text.length;
    if (len === 0 || len > cap) return null;
    const input = new Uint16Array(exports.memory.buffer, exports.input_ptr(), len);
    for (let i = 0; i < len; i++) input[i] = text.charCodeAt(i);
    const n = exports.reorder(len);
    if (n < 0) return null;
    const out = new Uint16Array(exports.memory.buffer, exports.output_ptr(), n);
    let s = '';
    for (let i = 0; i < n; i += 4096) s += String.fromCharCode.apply(null, out.subarray(i, i + 4096) as unknown as number[]);
    return s;
  };
}

export async function instantiateArabicWasm(bytes: BufferSource) {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  return makeReorder(instance.exports as unknown as Exports);
}

let started = false;
/** Browser: fetch /wasm/arabic_core.wasm once and switch the PDF text layer to it. */
export function loadArabicWasm(install: (fn: (text: string) => string | null) => void) {
  if (started || typeof window === 'undefined' || typeof WebAssembly === 'undefined') return;
  started = true;
  fetch('/wasm/arabic_core.wasm')
    .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
    .then(instantiateArabicWasm)
    .then(install)
    .catch(err => console.warn('[arabic-wasm] staying on the TypeScript path:', err));
}
