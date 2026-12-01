// Self-host the PDF.js worker, CMaps and standard fonts (same version react-pdf uses),
// so PDFs open without a third-party CDN and keep working offline in the PWA.
import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
const require = createRequire(import.meta.url);
const reactPdf = dirname(require.resolve('react-pdf/package.json'));
const nested = join(reactPdf, 'node_modules', 'pdfjs-dist');
const root = existsSync(nested) ? nested : dirname(require.resolve('pdfjs-dist/package.json', { paths: [reactPdf] }));
const out = 'public/pdfjs';
mkdirSync(out, { recursive: true });
cpSync(join(root, 'build', 'pdf.worker.min.mjs'), join(out, 'pdf.worker.min.mjs'));
cpSync(join(root, 'cmaps'), join(out, 'cmaps'), { recursive: true });
cpSync(join(root, 'standard_fonts'), join(out, 'standard_fonts'), { recursive: true });
console.log(`pdfjs ${require(join(root, 'package.json')).version} → ${out}`);
