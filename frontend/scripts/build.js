const fs = require('fs'),
  path = require('path');
const root = path.join(__dirname, '..');
const env = path.join(root, '.env');
if (fs.existsSync(env))
  for (const l of fs.readFileSync(env, 'utf8').split('\n')) {
    const m = /^API_URL=(.*)$/.exec(l.trim());
    if (m && process.env.API_URL === undefined) process.env.API_URL = m[1];
  }
const raw = process.env.API_URL ?? 'http://localhost:3000';
const api = raw ? new URL(raw).origin : ''; // empty = same origin (host proxies /api)
const out = path.join(root, 'dist');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'public'), out, { recursive: true });
fs.cpSync(path.join(root, 'src'), path.join(out, 'src'), { recursive: true });
fs.writeFileSync(
  path.join(out, 'src/config/config.js'),
  `window.APP_CONFIG={API_URL:${JSON.stringify(api)}};\n`,
);
const vendor = path.join(out, 'src/vendor');
fs.mkdirSync(vendor, { recursive: true });
for (const [source, target] of [
  ['three/build/three.min.js', 'three.min.js'],
  ['three/examples/js/shaders/CopyShader.js', 'CopyShader.js'],
  ['three/examples/js/shaders/LuminosityHighPassShader.js', 'LuminosityHighPassShader.js'],
  ['three/examples/js/postprocessing/EffectComposer.js', 'EffectComposer.js'],
  ['three/examples/js/postprocessing/RenderPass.js', 'RenderPass.js'],
  ['three/examples/js/postprocessing/ShaderPass.js', 'ShaderPass.js'],
  ['three/examples/js/postprocessing/UnrealBloomPass.js', 'UnrealBloomPass.js'],
  ['three/LICENSE', 'three-license.txt'],
  ['qrcode-generator/qrcode.js', 'qr.js'],
  ['@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2', 'figtree.woff2'],
  ['@fontsource-variable/figtree/LICENSE', 'figtree-license.txt'],
])
  fs.copyFileSync(path.join(root, 'node_modules', source), path.join(vendor, target));
const csp = `default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self'; img-src 'self' ${api} data: blob: https://image.tmdb.org https://www.themoviedb.org; connect-src 'self' ${api}; object-src 'none'; base-uri 'self'`;
const i = path.join(out, 'index.html');
fs.writeFileSync(
  i,
  fs
    .readFileSync(i, 'utf8')
    .replace('<!--CSP-->', `<meta http-equiv="Content-Security-Policy" content="${csp}">`),
);
console.log('Built dist/ for API', api || '(same origin)');
