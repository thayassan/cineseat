const http = require('http'),
  fs = require('fs'),
  path = require('path');
const root = path.join(__dirname, '..', 'dist'),
  port = Number(process.env.PORT) || 5173;
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};
http
  .createServer((req, res) => {
    let p;
    try {
      p = path.join(root, path.normalize(decodeURIComponent(req.url.split('?')[0])));
    } catch {
      p = '';
    }
    if (p === root + path.sep || p === root || (!path.extname(p) && !fs.existsSync(p)))
      p = path.join(root, 'index.html');
    if (!p.startsWith(root + path.sep) || !fs.existsSync(p) || !fs.statSync(p).isFile()) {
      res.writeHead(404);
      return res.end('Not found');
    }
    res.writeHead(200, {
      'Content-Type': types[path.extname(p)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
    });
    fs.createReadStream(p).pipe(res);
  })
  .listen(port, () => console.log('Frontend: http://localhost:' + port));
