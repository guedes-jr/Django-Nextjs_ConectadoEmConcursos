import { copyFile, mkdir } from "node:fs/promises";
import { basename } from "node:path";

const destination = new URL("../public/ocr/", import.meta.url);
await mkdir(destination, { recursive: true });
for (const file of [
  "tesseract.js/dist/worker.min.js",
  "tesseract.js-core/tesseract-core-lstm.wasm.js",
  "tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  "@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz",
]) {
  await copyFile(new URL("../node_modules/" + file, import.meta.url), new URL(basename(file), destination));
}
