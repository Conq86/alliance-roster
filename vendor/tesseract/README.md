# Tesseract OCR (vendored)

Used only by the planner's optional screenshot import (`planner-import.js`), to read building names
from the in-game Building List and the Tactical Plugin Stats popup. Loaded when the player opens the
import, never on a normal page load. Everything runs in the browser; no image leaves the device.

| File | From | Licence |
|---|---|---|
| tesseract.min.js, worker.min.js | tesseract.js 5.1.1 (npm), github.com/naptha/tesseract.js | Apache-2.0 (LICENSE-tesseract.js.md); bundled helpers listed in tesseract.min.js.LICENSE.txt |
| tesseract-core-lstm.wasm.js | tesseract.js-core 5.1.1 (npm), github.com/naptha/tesseract.js-core | Apache-2.0 (LICENSE-tesseract.js-core) |
| eng.traineddata.gz | @tesseract.js-data/eng 1.0.0, 4.0.0_best_int (npm), from tesseract-ocr/tessdata_best | MIT (package), Apache-2.0 (Tesseract data) |

Kept local because the site can't rely on a CDN being reachable, and so the exact versions are pinned.
