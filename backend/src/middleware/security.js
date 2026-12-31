const { HttpError } = require('../utils/respond');
exports.cors = (cfg, req, res) => {
  const o = req.headers.origin,
    allowed = cfg.origins.includes(o);
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST');
  }
  res.setHeader('Vary', 'Origin');
  // Only the signed, cookie-independent provider callback may omit Origin.
  if (req.method === 'POST' && req.url === '/api/payhere/notify') return;
  // CSRF defence: every write must come from a trusted origin
  if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method) && !allowed)
    throw new HttpError(403, 'Origin not allowed.');
};
exports.limiter = () => {
  const hits = new Map();
  return (cfg, req, name, max, ms) => {
    const ip =
      (cfg.trustProxy &&
        String(req.headers['x-forwarded-for'] || '')
          .split(',')
          .pop()
          .trim()) ||
      req.socket.remoteAddress;
    const now = Date.now();
    if (hits.size > 10000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    let h = hits.get(name + ip);
    if (!h || h.reset < now) hits.set(name + ip, (h = { n: 0, reset: now + ms }));
    if (++h.n > max) throw new HttpError(429, 'Too many requests. Please wait and try again.');
  };
};
exports.readJson = (req, max = 5000) =>
  new Promise((ok, no) => {
    if (!String(req.headers['content-type']).startsWith('application/json'))
      return no(new HttpError(415, 'Send JSON.'));
    let s = '';
    req.on('data', (d) => {
      s += d;
      if (s.length > max) {
        no(new HttpError(413, 'Request too large.'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        const j = JSON.parse(s);
        if (!j || typeof j !== 'object' || Array.isArray(j)) throw 0;
        ok(j);
      } catch {
        no(new HttpError(400, 'Bad request.'));
      }
    });
  });
