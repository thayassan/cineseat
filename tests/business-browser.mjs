// Only synthetic accounts and intercepted provider traffic.
import { chromium } from 'playwright';
import { existsSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';

test('cinema links, signup, owner billing and PayHere return on phone and desktop', async (t) => {
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const browser = await chromium.launch({
    executablePath: existsSync(chrome) ? chrome : undefined,
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const order = randomUUID(),
    hold = randomUUID();
  const origin = 'http://localhost:5173';
  const modes = [];
  const plan = {
    mode: 'demo',
    trial: '2030-09-01',
    slug: 'ocean-cinema',
    monthly: 4500,
    gateway: 'sandbox',
    listed: false,
  };
  const checkout = { film: 'f', show: 's', adult: 1, child: 0, seats: ['A1'] };
  const prices = { S: { adult: 1400, child: 1000 }, P: { adult: 1800, child: 1500 } };
  let next = 'subscription';
  await page.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname;
    if (url.host === 'sandbox.payhere.lk') {
      modes.push(new URLSearchParams(req.postData()).get('order_id'));
      return route.fulfill({ contentType: 'text/html', body: '<p>Test provider</p>' });
    }
    if (url.hostname !== 'localhost') return route.abort();
    if (!path.startsWith('/api/')) {
      const file = path.startsWith('/src/') ? path : '/index.html';
      const contentType =
        { css: 'text/css', js: 'text/javascript', woff2: 'font/woff2', svg: 'image/svg+xml' }[
          file.split('.').pop()
        ] || 'text/html';
      return route.fulfill({ body: readFileSync('frontend/dist' + file), contentType });
    }
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET,POST',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
    const data = req.postDataJSON();
    const respond = (reply) => route.fulfill({ headers, json: { success: true, data: reply } });
    const selected = url.searchParams.get('cinema');
    if (path === '/api/cinemas')
      return respond(
        data
          ? { slug: data.slug }
          : {
              signup: true,
              cinemas: [
                { slug: 'default-cinema', name: 'Default Cinema', default: true },
                { name: 'Ocean Cinema', slug: plan.slug, member: true },
              ],
            },
      );
    if (path === '/api/catalog')
      return respond({
        films: [{ id: 'f', title: 'Morning Light', meta: '2026 • English • Drama' }],
        halls: [{ id: 'h', rows: ['SSSS'], prices, name: 'Hall one' }],
        shows: [
          { id: 's', film_id: 'f', hall_id: 'h', show_date: '2099-01-12', time_label: '17:00' },
        ],
      });
    if (path === '/api/tenant')
      return respond({
        organization: { name: selected ? 'Ocean Cinema' : 'CineSeat', mode: 'sandbox' },
      });
    if (path === '/api/account/me')
      return respond({ email: 'test@example.invalid', verified: true, bookings: [] });
    if (selected !== plan.slug) errors.push('Wrong cinema ' + url.href);
    if (path === '/api/admin/access') return respond({ role: 'owner', organization_id: '123' });
    if (path === '/api/admin/subscription') {
      if (data) plan.listed = data.listed;
      return respond(plan);
    }
    if (path === '/api/admin/billing')
      return respond({
        orders: [
          {
            purpose: 'subscription',
            amount: 4500,
            created: '2027-01-01',
            state: 'tested',
            environment: 'sandbox',
            id: order,
          },
        ],
      });
    if (path === '/api/payhere/checkout') {
      if (data.kind !== next || data.expected !== (next === 'tickets' ? 1400 : 4500))
        errors.push('Wrong payment');
      return respond({
        action: 'https://sandbox.payhere.lk/pay/checkout',
        fields: { order_id: order },
      });
    }
    if (path === '/api/payhere/status')
      return respond({ purpose: next, state: 'tested', amount: 4500 });
    if (path === '/api/taken')
      return respond({
        open: true,
        taken: [],
        now: new Date(),
        deadline: new Date(Date.now() + 600000),
      });
    if (path === '/api/hold')
      return respond({
        mode: 'sandbox',
        prices,
        hold,
        expires: new Date(Date.now() + 300000),
        now: new Date(),
        deadline: new Date(Date.now() + 600000),
        email: 'test@example.invalid',
      });
    errors.push(path);
    return respond({});
  });
  const visit = (path) => page.goto(origin + path);
  const label = (name) => page.getByLabel(name, { exact: true });
  const capture = async (name) => {
    await page.waitForTimeout(300);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      true,
      page.url(),
    );
    assert.deepEqual(errors, []);
    if (process.env.STAFF_PREVIEW)
      await page.screenshot({
        path: process.env.STAFF_PREVIEW + '/' + name + '-' + page.viewportSize().width + '.png',
        fullPage: true,
      });
  };
  const payer = async () => {
    for (const [key, value] of Object.entries({
      first_name: 'Test',
      last_name: 'Customer',
      phone: '0771234567',
      city: 'Colombo',
      address: 'Sample',
    }))
      await page.locator('input[name=' + key + ']').fill(value);
  };
  const cinema = '?cinema=' + plan.slug;
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    await visit('/business');
    await label('Cinema name').fill('Ocean Cinema');
    await page.getByText(/Paid renewals are currently unavailable/).waitFor();
    assert.equal(await label('Short link').inputValue(), plan.slug);
    await capture('onboarding');
    await page.getByText('Create cinema', { exact: true }).click();
    await page.getByText('Continue to setup').click();
    await page.getByText('Free trial', { exact: true }).waitFor();
    await capture('subscription');
    if (!plan.listed) await page.getByText('List in directory').click();
    await page.getByText('Remove from directory').waitFor();
    await payer();
    await page.getByText('Test renewal with PayHere').click();
    await page.getByText('Test provider').waitFor();
    await visit('/payment/return' + cinema + '&order=' + order);
    await page.getByText('Test complete').waitFor();
    await visit('/admin/billing' + cinema);
    await page.getByText('Reference', { exact: true }).click();
    await capture('billing');
    await page.locator('.staff-brand').click();
    await label('Search cinemas').waitFor();
    await capture('directory');
    await label('Search cinemas').fill('ocean');
    await page.getByText('View cinema').click();
    await page.locator('.quick').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('cinema'), plan.slug);
  }
  plan.monthly = null;
  plan.gateway = null;
  await visit('/admin/subscription' + cinema);
  await page.getByText(/Paid renewals are currently unavailable/).waitFor();
  assert.equal(await page.locator('#renew-plan').count(), 0);
  await capture('trial-only');
  next = 'tickets';
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(
    (s) => sessionStorage.setItem('cs2:ocean-cinema', JSON.stringify({ st: { S: s } })),
    checkout,
  );
  await visit('/checkout' + cinema);
  await payer();
  await capture('checkout');
  await page.getByText('Test payment with PayHere').click();
  await page.getByText('Test provider').waitFor();
  assert.deepEqual(modes, [order, order, order]);
  assert.deepEqual(errors, []);
});
