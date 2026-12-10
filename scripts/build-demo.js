// Bina versi demo tanpa pelayan ke dist-demo/ (untuk dipaparkan sebagai artifak / laman statik).
// Guna: node scripts/build-demo.js
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'dist-demo');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'public'), out, { recursive: true });
fs.mkdirSync(path.join(out, 'js/lib'), { recursive: true });
for (const f of ['dates.js', 'takwim.js', 'planner.js', 'curriculum.js']) {
  fs.copyFileSync(path.join(root, 'src/lib', f), path.join(out, 'js/lib', f));
}
fs.copyFileSync(path.join(root, 'demo/mock-api.js'), path.join(out, 'js/api.js'));
fs.copyFileSync(path.join(root, 'demo/demo.js'), path.join(out, 'js/demo.js'));

const edit = (rel, pairs) => {
  const file = path.join(out, rel);
  let s = fs.readFileSync(file, 'utf8');
  for (const [from, to] of pairs) {
    if (!s.includes(from)) throw new Error(`${rel}: tidak jumpa "${from}"`);
    s = s.split(from).join(to);
  }
  fs.writeFileSync(file, s);
};

// Laluan mutlak -> relatif (artifak tidak dihoskan di akar domain).
edit('index.html', [
  ['href="/favicon.svg"', 'href="favicon.svg"'],
  ['href="/css/app.css"', 'href="css/app.css"'],
  ['<script type="module" src="/js/app.js"></script>', '<script type="module" src="js/app.js"></script>\n  <script type="module" src="js/demo.js"></script>'],
  ['<title>RancangCikgu</title>', '<title>RancangCikgu demo</title>\n  <meta name="claude:search" content="Demo sistem perancangan pengajaran untuk guru Malaysia. Guru mengisi kurikulum SK dan SP, takwim dan jadual waktu, kemudian RPT diagih automatik ke minggu persekolahan dan draf RPH setiap waktu disediakan untuk disunting dan dicetak. Aplikasi web berwarna hijau tua dengan menu sisi, jadual RPT dan kad RPH.">'],
]);
for (const f of ['legal/terma.html', 'legal/privasi.html']) {
  edit(f, [['href="/css/app.css"', 'href="../css/app.css"'], ['<a href="/">', '<a href="../index.html">']]);
}
edit('js/views/public.js', [["'/legal/", "'legal/"]]);
edit('js/views/rpt.js', [['window.print()', 'window.rcPrint()']]);
edit('js/views/rph.js', [['window.print()', 'window.rcPrint()']]);
// confirm() disekat dalam bingkai artifak: dalam demo, tindakan terus dijalankan.
edit('js/ui.js', [['return window.confirm(message);', 'return message ? true : true;']]);

// Pratonton cetakan: salin peraturan @media print ke bawah body.print-preview.
const cssFile = path.join(out, 'css/app.css');
let css = fs.readFileSync(cssFile, 'utf8');
const start = css.indexOf('@media print {');
let depth = 0;
let end = start;
for (let i = css.indexOf('{', start); i < css.length; i++) {
  if (css[i] === '{') depth++;
  else if (css[i] === '}' && --depth === 0) {
    end = i;
    break;
  }
}
const inner = css.slice(css.indexOf('{', start) + 1, end);
const preview = inner
  .split('}')
  .map((rule) => rule.trim())
  .filter((rule) => rule && !rule.startsWith('@page'))
  .map((rule) => {
    const [sel, decl] = rule.split('{');
    const scoped = sel
      .split(',')
      .map((x) => x.trim())
      .map((x) => (x === ':root' ? 'body.print-preview' : `body.print-preview ${x}`))
      .join(', ');
    return `${scoped} {${decl}}`;
  })
  .join('\n');
css += `
/* ---------- Demo ---------- */
.demo-bar { display: flex; flex-wrap: wrap; gap: 0.5rem 1rem; align-items: center; justify-content: space-between; background: #fff6e0; color: #5c3d00; border-bottom: 1px solid #f1d9a0; padding: 0.45rem 1rem; font-size: 0.85rem; }
.demo-actions { display: flex; gap: 0.4rem; flex-wrap: wrap; }
.demo-btn { background: #fff; border-color: #e5c77f; color: #5c3d00; }
.preview-close { display: none; position: fixed; right: 1rem; top: 1rem; z-index: 60; }
body.print-preview .preview-close { display: inline-flex; }
body.print-preview .demo-bar { display: none; }
body.print-preview { background: #fff; }
${preview}
body.print-preview .main { margin: 0 auto; max-width: 210mm; padding: 12mm 10mm; background: #fff; }
`;
fs.writeFileSync(cssFile, css);
console.log(`Demo dibina di ${out}`);
