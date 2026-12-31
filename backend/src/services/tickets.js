const PDF = require('pdfkit'),
  qr = require('qrcode');
exports.enabled = () =>
  Boolean(
    process.env.RESEND_API_KEY && process.env.TICKET_FROM && process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
exports.pdf = async (b) => {
  const png = await qr.toBuffer(b.code, { width: 512, margin: 4 });
  const doc = new PDF({ size: [400, 640], margin: 28 });
  const chunks = [];
  const done = new Promise((resolve, reject) => {
    doc.on('data', (x) => chunks.push(x));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc
    .rect(0, 0, 400, 640)
    .fill('#101f33')
    .fillColor('#61e5d3')
    .font('Helvetica-Bold')
    .fontSize(18)
    .text('CineSeat    /    ADMISSION', 28, 30);
  doc.fillColor('white').fontSize(22).text(b.film, 28, 78, { height: 58, ellipsis: true });
  doc
    .font('Helvetica')
    .fontSize(14)
    .text(b.date + '   /   ' + b.time + '   /   Colombo', 28, 144)
    .text(b.hall, 28, 170, { height: 20, ellipsis: true });
  doc
    .text('Seats   ' + b.seats.join(', '), 28, 204)
    .text(b.adult + ' adult   /   ' + b.child + ' child      LKR ' + b.total, 28, 247);
  doc.moveTo(28, 280).lineTo(372, 280).dash(4).stroke('#83a3b9');
  doc.fontSize(10).text(b.cinema || process.env.CINEMA_ADDRESS || 'CineSeat', 28, 287, {
    align: 'center',
    height: 14,
    ellipsis: true,
  });
  doc.image(png, 90, 304, { width: 220 });
  doc
    .font('Helvetica-Bold')
    .text(b.code, 28, 540, { align: 'center' })
    .font('Helvetica')
    .fontSize(11)
    .text('Show this code at entry. Arrive 15 minutes early.', 28, 578, { align: 'center' });
  doc.end();
  return done;
};
exports.start = (db) => {
  if (!db || !exports.enabled()) return;
  let running = false;
  async function deliver() {
    if (running) return;
    running = true;
    try {
      for (let i = 0; i < 10; i++) {
        const { data: m } = await db.rpc('ticket_delivery', { done: null });
        if (!m) return;
        const b = m.ticket,
          valid = m.kind !== 'Cancelled';
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          signal: AbortSignal.timeout(9000),
          headers: {
            Authorization: 'Bearer ' + process.env.RESEND_API_KEY,
            'Content-Type': 'application/json',
            'Idempotency-Key': m.id,
          },
          body: JSON.stringify({
            from: process.env.TICKET_FROM,
            to: [m.to],
            subject: 'CineSeat · ' + m.kind + ' · ' + b.film,
            text: [
              m.kind,
              b.film,
              b.date + ' ' + b.time + ' (Colombo)',
              b.cinema,
              b.hall,
              'Seats ' + b.seats.join(', '),
              'LKR ' + b.total,
              b.code,
              valid
                ? 'Show your ticket at entry. Please arrive 15 minutes early.'
                : 'This ticket is no longer valid.',
              (process.env.TICKET_SITE || 'https://cineseat-lk.vercel.app') +
                '/ticket/' +
                encodeURIComponent(b.code) +
                (b.cinemaSlug ? '?cinema=' + encodeURIComponent(b.cinemaSlug) : ''),
            ].join('\n'),
            attachments: valid
              ? [{ filename: 'CineSeat.pdf', content: (await exports.pdf(b)).toString('base64') }]
              : [],
          }),
        });
        if (response.ok) await db.rpc('ticket_delivery', { done: m.id });
        else console.warn('Ticket delivery pending', response.status);
      }
    } catch {
      console.warn('Ticket delivery will retry');
    } finally {
      running = false;
    }
  }
  setInterval(deliver, 15000).unref();
  deliver();
};
