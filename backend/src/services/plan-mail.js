// Separate from ticket mail so provisioning a sender never releases old tickets.
exports.enabled = (env = process.env) =>
  Boolean(env.RESEND_API_KEY && env.PLAN_FROM && env.SUPABASE_SERVICE_ROLE_KEY);
const subjects = {
  welcome: 'Welcome to your CineSeat trial',
  week: '7 days until your CineSeat access ends',
  three: '3 days until your CineSeat access ends',
  tomorrow: 'Your CineSeat access ends within 24 hours',
  expired: 'Your CineSeat access has expired',
};

exports.deliver = async function deliver(db, site, env = process.env, send = fetch) {
  if (!db || !exports.enabled(env)) return;
  for (let n = 0; n < 20; n++) {
    const { data: m, error } = await db.rpc('plan_delivery', { done: null });
    if (error) throw new Error('Reminder queue unavailable');
    if (!m) return;
    const date = new Date(m.deadline).toLocaleString('en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Colombo',
    });
    const url = new URL('/admin/subscription', site);
    url.searchParams.set('cinema', m.slug);
    const response = await send('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(9000),
      headers: {
        Authorization: 'Bearer ' + env.RESEND_API_KEY,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'plan/' + m.id,
      },
      body: JSON.stringify({
        from: env.PLAN_FROM,
        to: [m.to],
        subject: subjects[m.kind],
        text: [
          m.name,
          subjects[m.kind],
          (m.kind === 'expired' ? 'Access ended on ' : 'Access ends on ') +
            date +
            ' (Colombo time).',
          m.kind === 'welcome'
            ? 'Start by creating your hall, adding a film and scheduling a screening. Online bookings are in test mode.'
            : '',
          'After expiry, new sales pause. Existing tickets and check-in stay available. No automatic charges apply.',
          'Open your cinema plan to review access or contact CineSeat for an extension.',
          url.href,
        ]
          .filter(Boolean)
          .join('\n\n'),
      }),
    });
    if (!response.ok) {
      console.warn('Plan reminder pending', response.status);
      continue;
    }
    const ack = await db.rpc('plan_delivery', { done: m.id });
    if (ack.error) throw new Error('Could not record reminder delivery');
  }
};
exports.start = (db, site) => {
  if (!db || !exports.enabled()) return;
  const work = async () => {
    try {
      await exports.deliver(db, site);
    } catch {
      console.warn('Plan reminder delivery will retry');
    } finally {
      setTimeout(work, 5 * 60000).unref();
    }
  };
  work();
};
