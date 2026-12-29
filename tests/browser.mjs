// Run after npm run build. A disposable PostgreSQL instance supplies all staff data.
// Playwright intercepts requests in this browser only. No live Supabase traffic.
import { chromium } from 'playwright';
import { fixture } from './fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import admin from '../backend/src/controllers/admin.js';

test('staff browser checks', async (t) => {
  const { org, ids, users, root } = await fixture(t);
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const browser = await chromium.launch({ executablePath: existsSync(chrome) ? chrome : undefined });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.name + ': ' + err.message));
  page.on('dialog', (dialog) => dialog.accept());
  let user = 2;
  await page.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname;
    if (!['localhost', '127.0.0.1'].includes(url.hostname)) return route.abort();
    if (!path.startsWith('/api/')) {
      const file = path.startsWith('/src/') ? path : '/index.html';
      return route.fulfill({
        body: readFileSync('frontend/dist' + file),
        contentType: file.endsWith('.css')
          ? 'text/css'
          : file.endsWith('.js')
            ? 'text/javascript'
            : 'text/html',
      });
    }
    const headers = {
      'Access-Control-Allow-Origin': 'http://localhost:5173',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET,POST',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
    if (!path.startsWith('/api/admin/'))
      return route.fulfill({ headers, json: { success: true, data: { films: [] } } });
    const c = users[user];
    const client = {
      auth: { getUser: async () => ({ data: { user: { id: ids[user] } } }) },
      from() {
        return this;
      },
      select() {
        return this;
      },
      eq() {
        return this;
      },
      is() {
        return this;
      },
      async maybeSingle() {
        return {
          data: (
            await c.query(
              'select role from organization_members where organization_id=$1 and user_id=auth.uid() and revoked_at is null',
              [org],
            )
          ).rows[0],
        };
      },
      async rpc(fn, { p_org, op, args }) {
        try {
          return {
            data: (await c.query('select ' + fn + '($1,$2,$3) res', [p_org, op, args])).rows[0].res,
          };
        } catch (error) {
          return { error };
        }
      },
    };
    const req = Readable.from([request.postData() || '{}']);
    req.method = request.method();
    req.headers = { cookie: user < 0 ? '' : 'sid=' + randomUUID(), 'content-type': 'application/json' };
    const res = {
      writeHead(status) {
        this.status = status;
      },
      end(body) {
        this.body = body;
      },
    };
    try {
      await admin({ req, res, url, cfg: { organizationId: org }, supabase: { client: () => client } });
    } catch (e) {
      res.status = e.status || 500;
      res.body = JSON.stringify({ error: e.message });
    }
    return route.fulfill({
      headers,
      status: res.status,
      body: res.body,
      contentType: 'application/json',
    });
  });
  const visit = async (path) => {
    await page.goto('http://localhost:5173' + path);
    await page.waitForSelector(
      '#admin-content > div > :not([role=status]),#admin-email,.admin-card h1:text("Access denied")',
    );
  };
  const button = (name) => page.getByRole('button', { name, exact: true });
  const field = (name) => page.locator('[name="' + name + '"]').first();
  const check = async () => {
    assert.equal(await page.locator('[role=alert]').count(), 0, page.url());
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      page.url(),
    );
    assert.deepEqual(errors, []);
  };
  user = -1;
  await visit('/admin/films');
  assert.ok(page.url().endsWith('/admin/login'));
  user = 3;
  await visit('/admin');
  await page.getByText('Access denied').waitFor();
  user = 2;
  await visit('/admin/films');
  await page.getByText('Access denied').waitFor();
  await visit('/admin');
  await check();
  await page.getByRole('link', { name: 'Sales' }).click();
  await page.waitForSelector('#sell');
  await page.reload();
  await page.locator('[data-seat=A1]').click();
  await field('method').selectOption('card');
  await button('Record sale').click();
  await page.locator('.print-ticket').waitFor();
  const code = await page.locator('.receipt b').textContent();
  await check();
  await page.goBack();
  await page.waitForSelector('.desk-metrics');
  await visit('/admin/bookings');
  await field('q').fill(code);
  await button('Search').click();
  await page.locator('summary').first().click();
  await page.locator('.receipt').waitFor();
  await visit('/admin/check-in');
  await field('code').fill(code);
  await button('Validate ticket').click();
  await button('Check in').click();
  await page.getByText('Checked in successfully.').waitFor();
  await button('Validate ticket').click();
  await page.getByText(/already been checked/).waitFor();
  await check();
  for (const width of [375, 1366]) {
    await page.setViewportSize({ width, height: 850 });
    for (const path of ['/admin', '/admin/sales', '/admin/bookings', '/admin/check-in']) {
      await visit(path);
      await check();
    }
  }

  user = 1;
  await visit('/admin/staff');
  await page.getByText('Access denied').waitFor();
  await visit('/admin/sales');
  await page.getByText('Access denied').waitFor();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 864 });
    for (const part of ['films', 'halls', 'shows', 'pricing', 'customers', 'reports', 'audit-logs']) {
      await visit('/admin/' + part);
      await check();
      assert.equal(await page.getByText('Not built yet').count(), 0);
    }
  }
  await visit('/admin/films');
  await field('title').fill('Test matinee');
  await field('genre').fill('Family');
  await field('runtime').fill('90');
  await button('Add film').click();
  await page
    .getByText(/Test matinee/)
    .first()
    .waitFor();
  await visit('/admin/halls');
  await field('name').fill('Studio 2');
  await button('Add hall').click();
  await page
    .getByText(/Studio 2/)
    .first()
    .waitFor();
  await visit('/admin/shows');
  await field('film').selectOption({ label: 'Test matinee' });
  await field('hall').selectOption({ label: 'Studio 2' });
  await field('time').fill('19:00');
  await button('Schedule show').click();
  await page.getByText('Changes saved.').waitFor();
  await check();
  await visit('/admin/pricing');
  await field('Sadult').fill('1000');
  await button('Update prices').first().click();
  await page.getByText('Changes saved.').waitFor();
  await check();
  await visit('/admin/reports');
  await button('Run report').click();
  await page
    .getByText(/· card/)
    .first()
    .waitFor();
  await visit('/admin/audit-logs');
  await field('filter').fill('reprice');
  await page
    .getByText(/reprice/)
    .first()
    .waitFor();

  user = 0;
  for (const width of [375, 1366]) {
    await page.setViewportSize({ width, height: 820 });
    for (const part of [
      'staff',
      'settings',
      'branding',
      'security',
      'data-export',
      'billing',
      'subscription',
      'integrations',
      'delete-organization',
    ]) {
      await visit('/admin/' + part);
      await check();
      if (['billing', 'subscription', 'integrations', 'delete-organization'].includes(part))
        await page.locator('#admin-content').getByText('Coming soon').waitFor();
      else assert.equal(await page.getByText('Not built yet').count(), 0);
    }
  }
  await visit('/admin/staff');
  await page.reload();
  await button('Grant access').waitFor();
  await visit('/admin/settings');
  await field('name').fill('Local Cinema');
  await button('Save settings').click();
  await page.getByText('Changes saved.').waitFor();
  await check();
  await visit('/admin/branding');
  await button('Save branding').click();
  await page.getByText('Changes saved.').waitFor();
  await visit('/admin/security');
  await button('Suspend access').first().click();
  await button('Resume access').click();
  await page.getByText('Changes saved.').waitFor();
  await check();
  await visit('/admin/data-export');
  const download = page.waitForEvent('download');
  await button('Download bookings').click();
  const file = await (await download).path();
  const rows = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(rows.length, 1);
  assert.ok(!('code' in rows[0]));
  await check();
});
