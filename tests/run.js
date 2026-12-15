// Detection regression test.
// Usage: npm test          (check all scans)
//        npm test -- --update   (save current results as expected, after you checked them)
const fs = require('fs');
const path = require('path');
const jpeg = require('jpeg-js');

const WORK_SIZE = 1200;  // same as in index.html
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const code = html.slice(html.indexOf('// DETECT START'), html.indexOf('// DETECT END'));
const { detectCards } = new Function(code + '; return { detectCards };')();

// Bilinear resize to the working size, like the browser canvas does.
function workCopy(img) {
  const k = Math.min(1, WORK_SIZE / Math.max(img.width, img.height));
  const w = Math.round(img.width * k), h = Math.round(img.height * k);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, (y + 0.5) / k - 0.5), y0 = Math.max(0, Math.floor(sy)), y1 = Math.min(img.height - 1, y0 + 1), fy = sy - y0;
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, (x + 0.5) / k - 0.5), x0 = Math.max(0, Math.floor(sx)), x1 = Math.min(img.width - 1, x0 + 1), fx = sx - x0;
      for (let c = 0; c < 4; c++) {
        const p = (xx, yy) => img.data[(yy * img.width + xx) * 4 + c];
        out[(y * w + x) * 4 + c] = (p(x0, y0) * (1 - fx) + p(x1, y0) * fx) * (1 - fy) + (p(x0, y1) * (1 - fx) + p(x1, y1) * fx) * fy;
      }
    }
  }
  return { data: out, width: w, height: h, scale: img.width / w };
}

function detect(file) {
  const img = jpeg.decode(fs.readFileSync(file), { useTArray: true, formatAsRGBA: true });
  const work = workCopy(img);
  return detectCards(work).cards.map(({ box: b }) => ({
    cx: Math.round(b.cx * work.scale), cy: Math.round(b.cy * work.scale),
    w: Math.round(b.w * work.scale), h: Math.round(b.h * work.scale),
    deg: +(b.a * 180 / Math.PI).toFixed(2),
  }));
}

// A found box matches when center and size are within 2% of the card size, and angle within 0.5°.
function matches(e, f) {
  const tol = 0.02 * Math.max(e.w, e.h);
  return Math.abs(e.cx - f.cx) <= tol && Math.abs(e.cy - f.cy) <= tol &&
    Math.abs(e.w - f.w) <= tol && Math.abs(e.h - f.h) <= tol && Math.abs(e.deg - f.deg) <= 0.5;
}

const dir = path.join(__dirname, 'scans');
const expFile = path.join(__dirname, 'expected.json');
const expected = fs.existsSync(expFile) ? JSON.parse(fs.readFileSync(expFile, 'utf8')) : {};
const update = process.argv.includes('--update');
let failed = 0;

for (const name of fs.readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f)).sort()) {
  const found = detect(path.join(dir, name));
  if (update) { expected[name] = found; console.log(`saved  ${name}: ${found.length} cards`); continue; }
  const exp = expected[name];
  if (!exp) { console.log(`skip   ${name}: no expected result (run with --update)`); continue; }
  const missing = exp.filter((e) => !found.some((f) => matches(e, f)));
  const ok = !missing.length && found.length === exp.length;
  if (!ok) failed++;
  console.log(`${ok ? 'ok    ' : 'FAIL  '} ${name}: ${found.length} of ${exp.length} cards` +
    (ok ? '' : `\n       expected: ${JSON.stringify(exp)}\n       found:    ${JSON.stringify(found)}`));
}

if (update) fs.writeFileSync(expFile, JSON.stringify(expected, null, 2) + '\n');
process.exit(failed ? 1 : 0);
