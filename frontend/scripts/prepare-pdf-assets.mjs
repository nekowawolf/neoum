import { cpSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Ship PDF.js resources from the installed version; no third-party CDN requests.
const require = createRequire(import.meta.url);
const source = dirname(require.resolve("pdfjs-dist/package.json"));
const destination = fileURLToPath(new URL("../public/pdfjs/", import.meta.url));
mkdirSync(destination, { recursive: true });
for (const folder of ["cmaps", "standard_fonts", "wasm"]) {
  cpSync(join(source, folder), join(destination, folder), { recursive: true });
}