import { chromium } from 'playwright';
import { existsSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

test('super admin sign-in, audit trail, mobile controls, plans and reminder status', async (t) => {
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const browser = await chromium.launch({
    executablePath: existsSync(chrome) ? chrome : undefined,
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(4800);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const origin = 'http://localhost:5173';
  let step = 'denied',
    reauth = false;
  const venue = {
    id: 'ocean',
    name: 'Ocean Cinema',
    slug: 'ocean-cinema',
    review: 'pending',
    active: true,
    mode: 'demo',
    status: 'Trial',
    trial: '2027-01-13',
    deadline: '2027-01-13',
    staff: 2,
    halls: 1,
    shows: 4,
    films: 3,
    salesValue: 0,
    bookings: 4,
    owners: [{ email: 'alex@example.invalid', name: 'Alex' }],
    created: '2026-12-30',
    revision: 0,
  };
  const packages = ['Starter', 'Professional', 'Enterprise'].map((name, i) => ({
    name,
    staff: [3, 15, null][i],
    halls: [1, 5, null][i],
    map3d: i > 0,
    branding: i > 0,
    reports: i > 0,
    revision: 0,
  }));
  const data = {
    now: '2027-01-10',
    cinemas: [
      venue,
      {
        ...venue,
        name: 'Park Theatre',
        slug: 'park-theatre',
        id: 'park',
        deadline: '2027-02-10',
        status: 'Manual',
        review: 'approved',
        package: 'Professional',
      },
      {
        ...venue,
        id: 'home',
        name: 'CineSeat',
        slug: 'default-cinema',
        review: null,
        status: 'Original',
        deadline: null,
        exempt: true,
      },
    ],
    packages,
    mail: [{ org: 'ocean', kind: 'three', due: '2027-01-10' }],
    events: [],
    renewals: false,
    mailEnabled: false,
  };
  await page.route('**/*', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (new URL(req.url()).hostname !== 'localhost') return route.abort();
    if (!path.startsWith('/api/')) {
      const file = path.startsWith('/src/') ? path : '/index.html';
      return route.fulfill({
        body: readFileSync('frontend/dist' + file),
        contentType:
          { js: 'text/javascript', css: 'text/css', woff2: 'font/woff2' }[file.split('.').pop()] ||
          'text/html',
      });
    }
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET,POST',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const reply = (data = {}, status = 200) =>
      route.fulfill({
        headers,
        status,
        json: { success: status === 200, data, error: status === 200 ? null : 'Access denied.' },
      });
    if (path === '/api/catalog') return reply({ films: [] });
    if (path === '/api/tenant') return reply({ organization: { name: 'CineSeat' } });
    if (path === '/api/account/refresh') return reply({}, 401);
    if (path === '/api/account/password') {
      step = 'mfa';
      return reply();
    }
    if (path === '/api/account/mfa') return reply({ factors: [{ id: 'totp' }] });
    if (path === '/api/account/mfa-verify') {
      step = 'ready';
      reauth = false;
      return reply();
    }
    if (path === '/api/super-admin') {
      if (step !== 'ready')
        return reply(step === 'mfa' ? { step } : {}, step === 'out' ? 401 : 403);
      if (req.method() === 'GET') return reply(data);
      if (reauth) return reply({ step: 'reauth' }, 403);
      const body = req.postDataJSON();
      assert.equal(body.reason, 'Support request');
      if (body.action === 'extend') {
        assert.equal(body.days, '14');
        assert.equal(body.id, 'ocean');
        venue.revision++;
        venue.deadline = venue.trial = '2027-01-27';
        data.events.push({
          occurred: data.now,
          actor: 'ops@example.invalid',
          reason: body.reason,
          target: 'ocean',
          action: 'extend',
          previous: { trial: '2027-01-13' },
          current_state: { trial: venue.trial },
        });
      } else if (body.action === 'package') {
        assert.equal(body.package, 'Starter');
        assert.equal(body.halls, 2);
        assert.equal(body.price, null);
        packages[0].halls = 2;
      } else errors.push(body.action);
      return reply({ saved: true });
    }
    errors.push(path);
    return reply();
  });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const check = async (name) => {
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect.getTiming().iterations === 1)
          .map((a) => a.finished.catch(() => {})),
      ),
    );
    assert.deepEqual(errors, []);
    assert.equal(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth + 1 &&
          [...document.querySelectorAll('dialog[open]')].every(
            (d) => d.scrollWidth <= d.clientWidth + 1,
          ),
      ),
      true,
      name,
    );
    if (process.env.STAFF_PREVIEW)
      await page.screenshot({
        path: process.env.STAFF_PREVIEW + '/platform-' + name + '.png',
        fullPage: true,
      });
  };
  await page.goto(origin + '/super-admin');
  await page.getByText('Access restricted').waitFor();
  assert.equal(await page.locator('.pa').count(), 0);
  step = 'out';
  await page.reload();
  await page.getByLabel('Email address').fill('ops@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('example-only');
  await button('Sign in').click();
  await page.getByLabel('Authenticator code').fill('123456');
  await button('Verify').click();
  await page.getByText('Registered cinemas').waitFor();
  for (const width of [1366, 768, 320, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await check('list-' + width);
    await page.locator('[data-id="home"]').click();
    assert.equal(await page.locator('[data-act]').count(), 0);
    await page.locator('[data-id="ocean"]').click();
    await check('details-' + width);
    await button('Extend trial').click();
    await check('extend-' + width);
    await button('Cancel').click();
    await button('Plans').click();
    await check('plans-' + width);
    await button('Cinemas').click();
  }
  await page.getByLabel('Search cinemas').fill('ocean');
  assert.equal(await page.locator('[data-id]').count(), 1);
  if (!(await button('Extend trial').count())) await page.locator('[data-id="ocean"]').click();
  await button('Extend trial').click();
  await page.locator('select[name=days]').selectOption('14');
  await page.getByLabel('Reason for change').fill('Support request');
  reauth = true;
  await button('Confirm change').click();
  await page.getByLabel('Authenticator code').fill('123456');
  await button('Verify').click();
  await page.getByText('27 Jan 2027', { exact: true }).waitFor();
  await button('Plans').click();
  await button('Edit plan').first().click();
  await page.getByLabel('Hall limit').fill('2');
  await page.getByLabel('Reason for change').fill('Support request');
  await button('Confirm change').click();
  await page.getByText('2 halls', { exact: true }).waitFor();
  await button('Activity').click();
  await page.getByText('Support request', { exact: true }).waitFor();
  await check('activity');
  await button('Reminders').click();
  await page.getByText('Sender needed').waitFor();
  await check('reminders');
});
