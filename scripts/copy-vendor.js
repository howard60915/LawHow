// Copies Quill's dist files into renderer/vendor so the app works offline (no CDN).
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const src = path.join(root, 'node_modules', 'quill', 'dist');
const dst = path.join(root, 'renderer', 'vendor');
fs.mkdirSync(dst, { recursive: true });
for (const f of ['quill.js', 'quill.snow.css']) {
  fs.copyFileSync(path.join(src, f), path.join(dst, f));
}
console.log('vendor: copied quill.js, quill.snow.css');
