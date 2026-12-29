// Quelle von vendor/ocr/engine.min.mjs. Bauen (in einem Ordner mit ppu-paddle-ocr, onnxruntime-web und esbuild):
// npx esbuild ocr-engine.js --bundle --minify --format=esm --platform=browser --alias:onnxruntime-web=onnxruntime-web/wasm --outfile=engine.min.mjs
// Danach OCR in sw.js erhöhen.
import * as ort from 'onnxruntime-web';
import { PaddleOcrService } from 'ppu-paddle-ocr/web';
export async function createEngine(base) {
  ort.env.wasm.wasmPaths = base;
  if (!self.crossOriginIsolated) ort.env.wasm.numThreads = 1;
  const get = async f => { const r = await fetch(base + f); if (!r.ok) throw new Error(f + ' ' + r.status); return r.arrayBuffer(); };
  const [detection, recognition, charactersDictionary] = await Promise.all(['det.onnx', 'rec.onnx', 'dict.txt'].map(get));
  const s = new PaddleOcrService({ model: { detection, recognition, charactersDictionary }, session: { executionProviders: ['wasm'] } });
  await s.initialize();
  return async canvas => (await s.recognize(canvas, { flatten: true, noCache: true })).results.map(r => ({ text: r.text, confidence: r.confidence, ...r.box }));
}
