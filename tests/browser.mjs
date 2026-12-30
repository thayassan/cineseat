// Run after npm run build. A disposable PostgreSQL instance supplies all staff data.
// Playwright intercepts requests in this browser only. No live Supabase traffic.
import { chromium } from 'playwright';
import { fixture } from './fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { randomUUID, randomInt } from 'node:crypto';
import { Readable } from 'node:stream';
import tickets from '../backend/src/services/tickets.js';
import admin from '../backend/src/controllers/admin.js';

test('role access, counter sale, admission, manager and owner controls, phone checkout and ticket', async (t) => {
  const { org, ids, users, root, rpc } = await fixture(t);
  // Keep the seeded matinees on sale even when tests run after showtime.
  await root.query(
    "update shows set starts_at=now()+interval '9 hours'+(time_label::time-time '15:00'),ends_at=now()+interval '11 hours'+(time_label::time-time '15:00') where show_date=cs.today()",
  );
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const browser = await chromium.launch({
    executablePath: existsSync(chrome) ? chrome : undefined,
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.name + ': ' + err.message));
  page.on('dialog', (dialog) => dialog.accept());
  let user = 2;
  const profiles = new Map();
  const challenge = String(randomInt(100000, 1000000));
  const publicData = async () => {
    const result = {};
    for (const name of ['films', 'halls', 'shows'])
      result[name] = (
        await root.query(
          'select *' +
            (name === 'shows' ? ',show_date::text as show_date' : '') +
            ' from ' +
            name +
            ' where active and organization_id=$1',
          [org],
        )
      ).rows;
    return result;
  };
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
          : file.endsWith('.svg')
            ? 'image/svg+xml'
            : file.endsWith('.woff2')
              ? 'font/woff2'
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
    if (path === '/api/admin/tmdb') {
      const posters = ['a', 'b'].map((x) => 'https://image.tmdb.org/t/p/w500/' + x + '.jpg');
      const data = !url.searchParams.has('id')
        ? { items: [{ id: 42, title: 'Island Lights', year: '2025', language: 'Tamil' }] }
        : {
            film: {
              tmdb_id: '42',
              title: 'Island Lights',
              runtime: 109,
              language: 'Tamil',
              genre: 'Drama',
              poster: posters[0],
            },
            posters,
            backdrops: [],
          };
      return route.fulfill({ headers, json: { success: true, data } });
    }
    if (!path.startsWith('/api/admin/')) {
      const ok = (data) => route.fulfill({ headers, json: { success: true, data } });
      const deny = () =>
        route.fulfill({ headers, status: 401, json: { success: false, error: 'Please sign in.' } });
      if (path === '/api/catalog') return ok(await publicData());
      if (path === '/api/simulations')
        return ok(await rpc(users[user], 'simulate', 'dashboard', {}, org));
      if (path === '/api/tenant') return ok({});
      if (path === '/api/taken') {
        const taken = (
          await root.query('select checkout_status($1,$2) taken', [
            org,
            url.searchParams.get('show'),
          ])
        ).rows[0].taken;
        return ok(taken);
      }
      if (path === '/api/account/code') return ok({ sent: true });
      if (path === '/api/account/verify' && request.postDataJSON().code === challenge) {
        user = 3;
        return ok({ ok: true });
      }
      if (user < 0) return deny();
      if (path === '/api/account/update') {
        profiles.set(user, request.postDataJSON());
        return ok({ saved: true });
      }
      if (path === '/api/account/options')
        return ok(await rpc(users[user], 'account_options', 'read'));
      if (path === '/api/account/me')
        return ok({
          email: 'person3@example.invalid',
          verified: true,
          ...profiles.get(user),
          bookings: (
            await root.query('select cs.receipt(b) as item from bookings b where b.user_id=$1', [
              ids[user],
            ])
          ).rows.map((x) => x.item),
        });
      if (path === '/api/book' || path === '/api/hold') {
        const b = request.postDataJSON();
        return ok(
          (
            await users[user].query(
              path === '/api/book' ? 'select simulate($1,$2,$3) b' : 'select checkout($1,$2,$3) b',
              [org, path === '/api/book' ? 'confirm' : b.release ? 'release' : 'reserve', b],
            )
          ).rows[0].b,
        );
      }
      if (path.startsWith('/api/ticket/')) {
        if (request.method() === 'POST' && request.postDataJSON().cmd !== 'pdf') {
          const args = request.postDataJSON();
          return ok(
            (
              await users[user].query('select my_ticket($1,$2,$3) b', [
                path.split('/').at(-1),
                args.cmd,
                args,
              ])
            ).rows[0].b,
          );
        }
        const b = (
          await users[user].query("select my_ticket($1,'read','{}') b", [path.split('/').at(-1)])
        ).rows[0].b;
        if (!b) return deny();
        if (request.method() === 'POST' && request.postDataJSON().cmd === 'pdf')
          return ok({ pdf: (await tickets.pdf(b)).toString('base64') });
        return ok(b);
      }
      return deny();
    }
    const c = users[user];
    const client = {
      auth: { getUser: async () => ({ data: { user: { id: ids[user] } } }) },
      async rpc(fn, { p_org, op, args }) {
        try {
          if (fn === 'staff_assurance')
            return { data: (await c.query('select staff_assurance($1) res', [p_org])).rows[0].res };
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
    req.headers = {
      cookie: user < 0 ? '' : 'sid=' + randomUUID(),
      'content-type': 'application/json',
    };
    const res = {
      writeHead(status) {
        this.status = status;
      },
      end(body) {
        this.body = body;
      },
    };
    try {
      await admin({
        req,
        res,
        url,
        cfg: { organizationId: org },
        supabase: { client: () => client },
      });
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
    if (
      process.env.STAFF_PREVIEW &&
      /\/admin(\/sales|\/pricing)?$/.test(page.url()) &&
      (await page.locator('.desk').count())
    ) {
      const pageName = new URL(page.url()).pathname.split('/').at(-1);
      await page.waitForTimeout(450);
      await page.screenshot({
        path: process.env.STAFF_PREVIEW + '/' + pageName + '-' + page.viewportSize().width + '.png',
      });
    }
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
  await button('Find a staff page').click();
  await page.locator('.staff-search input').fill('sales');
  assert.equal(await page.locator('.staff-matches a').count(), 1);
  await page.locator('.staff-search input').press('Enter');
  await page.waitForSelector('#sell');
  await page.reload();
  await page.locator('[data-seat=A1]').click();
  await field('method').selectOption('card');
  await button('Record sale').click();
  await page.locator('.print-ticket .qr svg').waitFor();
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
  await visit('/admin');
  await page.getByText('Today’s counter sales').waitFor();
  await visit('/admin/banners');
  await button('Save mode').click();
  await page.getByText('Smart mode saved').waitFor();
  const art = await page.locator('.desk-heading').screenshot();
  await page
    .locator('[data-upload="desktop"]')
    .setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer: art });
  await page.waitForFunction(() =>
    document.querySelector('[data-preview=desktop]')?.src.startsWith('data:image/webp'),
  );
  await field('seconds').fill('9');
  await button('Save banner').click();
  await page.getByText('Banner saved.').waitFor();
  const active = (await root.query('select active_banners($1) list', [org])).rows[0].list;
  assert.equal(active[0].desktop, true);
  assert.equal(active[0].seconds, 9);
  await page.waitForFunction(() =>
    document.querySelector('[data-preview=desktop]')?.src.startsWith('data:image/webp'),
  );
  await check();
  await visit('/admin/staff');
  await page.getByText('Access denied').waitFor();
  await visit('/admin/sales');
  await page.getByText('Access denied').waitFor();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 864 });
    for (const part of [
      'films',
      'halls',
      'shows',
      'pricing',
      'banners',
      'customers',
      'reports',
      'audit-logs',
    ]) {
      await visit('/admin/' + part);
      await check();
      if (part === 'halls') {
        const capture = async (label) => {
          if (process.env.HALL_PREVIEW) {
            await page.waitForTimeout(400);
            await page.screenshot({
              path: process.env.HALL_PREVIEW + '/' + label + width + '.png',
            });
          }
        };
        await capture('halls');
        await button('＋ Add hall').click();
        await field('template').selectOption({ label: 'Small hall' });
        await button('Generate layout').click();
        await button('VIP').click();
        await page.locator('[data-pos="0:0"]').click();
        await page.locator('[data-pos="0:0"].hs-V').waitFor();
        await button('Undo').click();
        await page.locator('[data-pos="0:0"].hs-S').waitFor();
        await button('Redo').click();
        await capture('edit');
        const fit = async () =>
          assert.ok(
            await page.locator('.hs dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1),
          );
        await fit();
        await button('Customer preview').click();
        await page.locator('.hs-scroll [data-seat=A1]').click();
        await button('3D preview').click();
        await page
          .frameLocator('.hs-model iframe')
          .locator('body > canvas')
          .first()
          .waitFor({ timeout: 9000 });
        await capture('view');
        await fit();
        await button('Designer').click();
        await button('Close').click();
        await button('Schedule').first().click();
        await field('runtime').fill('100');
        await capture('schedule');
        await fit();
        await button('Close').click();
        await button('Calendar').click();
        await field('range').selectOption({ label: 'Week' });
        await fit();
        await button('Close').click();
        await check();
      }
      if (part === 'films') {
        if (process.env.STAFF_PREVIEW)
          await page.screenshot({ path: process.env.STAFF_PREVIEW + '/films-' + width + '.png' });
        for (const label of ['Discover', 'Trending', 'Upcoming']) {
          await button(label).click();
          await page.locator('.fs-shelf [data-import]').first().waitFor();
          await check();
        }
        const search = page.getByRole('combobox', { name: 'Search library and TMDB' });
        await search.fill('Island');
        await page.locator('#fs-results [data-import]').click();
        await button('Poster 1').waitFor();
        assert.equal(await field('title').inputValue(), 'Island Lights');
        await field('runtime').fill('121');
        await button('Refresh from TMDB').click();
        await button('Apply selected').click();
        assert.equal(await field('runtime').inputValue(), '121');
        await button('Close editor').click();
        await search.fill('');
        await search.press('Escape');
        await page.locator('#new-film').click();
        await field('title').fill('Island');
        await page.getByRole('option', { name: /Island Lights/ }).waitFor();
        await field('title').press('ArrowDown');
        await field('title').press('Enter');
        await button('Poster 2').click();
        assert.ok((await field('poster').inputValue()).endsWith('/b.jpg'));
        assert.equal(await field('runtime').inputValue(), '109');
        await field('runtime').fill('111');
        assert.ok(
          await page.locator('.studio dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1),
        );
        if (process.env.STAFF_PREVIEW)
          await page.screenshot({ path: process.env.STAFF_PREVIEW + '/editor-' + width + '.png' });
        if (width === 390) await button('Close editor').click();
        else {
          await page.getByText('Upload custom artwork').click();
          await page.locator('[data-slot=image]').setInputFiles({
            name: 'backdrop.png',
            mimeType: 'image/png',
            buffer: await page.screenshot(),
          });
          await page.locator('.fs-wide img').waitFor();
          await page
            .locator('[data-slot=poster]')
            .setInputFiles({ name: 'art.png', mimeType: 'image/png', buffer: art });
          await page.locator('.fs-preview img[src^="data:"]').waitFor();
          await button('Rotate & crop poster').click();
          await button('Rotate 90°').click();
          await button('Use poster').click();
          await button('Save draft').click();
          await page.getByText('Changes saved.').waitFor();
          await search.fill('Island');
          await page.locator('#fs-results [data-local]').click();
          assert.match(await field('image').inputValue(), /^\/api\/film-art\//);
          assert.equal(await field('runtime').inputValue(), '111');
          await button('Close editor').click();
        }
      }
      assert.equal(await page.getByText('Not built yet').count(), 0);
    }
  }
  await visit('/admin/films');
  await page.locator('#new-film').click();
  await field('title').fill('Test matinee');
  await field('genre').fill('Family');
  await field('runtime').fill('90');
  await button('Publish film').click();
  await page
    .getByText(/Test matinee/)
    .first()
    .waitFor();
  await visit('/admin/halls');
  await button('＋ Add hall').click();
  await field('name').fill('Studio 2');
  await button('Add hall').click();
  await page
    .getByText(/Studio 2/)
    .first()
    .waitFor();
  await visit('/admin/shows');
  await button('Tomorrow').click();
  await button('＋ Schedule movies').click();
  await field('film').selectOption({ label: 'Test matinee' });
  await field('hall').selectOption({ label: 'Studio 2' });
  assert.equal(await field('audio').inputValue(), 'English');
  await field('audio').fill('');
  await button('Review schedule').click();
  assert.ok(
    await field('audio').evaluate(
      (x) => x === document.activeElement && x.getAttribute('aria-invalid') === 'true',
    ),
  );
  await field('audio').fill('English');
  await button('Continue').click();
  assert.equal(await field('minutes').inputValue(), '90');
  await field('time').fill('');
  await field('minutes').fill('');
  await button('Review schedule').click();
  assert.equal(await page.locator('.sw-problems button').count(), 2);
  await page.locator('.sw-problems button').filter({ hasText: 'start time' }).click();
  assert.ok(await field('time').evaluate((x) => x === document.activeElement));
  await field('minutes').fill('90');
  assert.ok(await page.locator('.sw-time [data-do=suggest]').isEnabled());
  await page.locator('.sw-time [data-do=suggest]').click();
  assert.ok(await field('time').inputValue());
  await field('time').fill('19:00');
  if (process.env.SHOW_PREVIEW) await page.screenshot({ path: '/tmp/sw-time.png' });
  await button('Continue').click();
  await field('pricing').selectOption('Custom');
  await field('Sadult').fill('');
  await button('Review schedule').click();
  assert.ok(await field('Sadult').evaluate((x) => x === document.activeElement));
  await field('pricing').selectOption('Hall prices');
  assert.equal(await page.locator('.sw-problems button').count(), 0);
  if (process.env.SHOW_PREVIEW) {
    await page.waitForTimeout(500);
    await page.screenshot({ path: '/tmp/sp-desktop.png' });
  }
  await button('Review schedule').click();
  await button('Schedule show').click();
  await page.getByText('Changes saved.').waitFor();
  await check();
  const matinee = page.locator('.sp-card').filter({ hasText: 'Test matinee' });
  await matinee.click();
  await page.locator('.sp-seat').first().waitFor();
  await button('Edit show').click();
  await button('Continue').click();
  await field('time').fill('18:30');
  await button('Review schedule').click();
  await button('Save changes').click();
  await matinee.filter({ hasText: '18:30' }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  const sourceId = await matinee.getAttribute('data-id');
  const source = (await root.query('select film_id from shows where id=$1', [sourceId])).rows[0];
  const purchased = (
    await users[3].query('select create_booking($1,$2,1,0,$3,null) b', [
      source.film_id,
      sourceId,
      ['A1'],
    ])
  ).rows[0].b;
  await button('＋ Schedule movies').click();
  await field('film').selectOption({ label: 'Test matinee' });
  await field('hall').selectOption({ label: 'Large Hall' });

  await button('＋ Add another movie or hall').click();
  await page.locator('dialog [name=hall]').nth(1).selectOption({ label: 'Small Hall' });
  await button('Continue').click();
  const tomorrow = await field('date').inputValue();
  const todayInColombo = new Date(Date.parse(tomorrow) - 86400000).toISOString().slice(0, 10);
  await field('date').fill(todayInColombo);
  await field('time').fill('00:00');
  await button('Review schedule').click();
  assert.ok(
    await field('time').evaluate(
      (x) =>
        x === document.activeElement &&
        x.getBoundingClientRect().top > 50 &&
        x.getBoundingClientRect().bottom < innerHeight - 80,
    ),
  );
  await page.locator('.sw-error').filter({ hasText: 'has passed' }).first().waitFor();
  if (process.env.SHOW_PREVIEW) await page.screenshot({ path: '/tmp/sw-error.png' });
  await field('skip').check();
  await button('Review schedule').click();
  await page.getByText(/Excluded 1 expired/).waitFor();
  await button('Back').click();
  await button('Back').click();
  await field('date').fill(tomorrow);
  await field('time').fill('11:00');
  await page.locator('dialog [name=time]').nth(1).fill('10:00');
  await button('Review schedule').click();
  await button('Publish 2 shows').click();
  await page.locator('.sp-card').filter({ hasText: '11:00' }).first().waitFor();
  const original = page.locator('.sp-card[data-id="' + sourceId + '"]');
  await original.click();
  await page.locator('[data-seat="A1"][data-state="Booked"]').click();
  await button('Transfer booking').click();
  await page.locator('.sp-target .sp-fit input').check();
  assert.ok(await button('Confirm transfer').isDisabled());
  await page.locator('.sp-target [name=accepted]').check();
  if (process.env.SHOW_PREVIEW) await page.screenshot({ path: '/tmp/sp-mobile.png' });
  await button('Confirm transfer').click();
  await page.locator('dialog').getByText(/11:00/).first().waitFor();
  await page.locator('summary').filter({ hasText: purchased.code }).waitFor();
  await button('Close').click();
  await original.click();
  await button('Pause sales').click();
  await button('Resume sales').waitFor();
  await check();
  await button('Cancel show').click();
  await field('reason').fill('Test cancellation');
  await button('Confirm cancellation').click();
  await matinee.filter({ hasText: 'Cancelled' }).waitFor();
  await check();
  await page.setViewportSize({ width: 1440, height: 864 });
  await visit('/admin/pricing');
  await field('Sadult').fill('1000');
  await button('Update prices').first().click();
  await page.getByText('Changes saved.').waitFor();
  await check();
  await visit('/admin/reports');
  await page.getByText('Test payments · Latest 50').click();
  await page.getByText('No test payments yet.').waitFor();
  await button('Run report').click();
  await page.getByRole('heading', { name: 'Online bookings · includes tests' }).waitFor();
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
  assert.equal(rows.length, 2);
  assert.ok(rows.every((row) => !('code' in row)));
  await check();

  user = -1;
  await page.setViewportSize({ width: 390, height: 844 });
  const go = (p) => page.goto('http://localhost:5173' + p);
  await go('/');
  const headline = page.locator('.spotlight h1');
  await headline.waitFor();
  assert.ok(
    await page.evaluate(() => {
      const saved = C.banners;
      C.banners = [{ film: C.films[0].id }];
      const smart = featuredFilms();
      C.bannerMode = 'Manual';
      const manual = featuredFilms();
      C.banners = saved;
      C.bannerMode = 'Smart';
      return smart.length > 1 && manual.length === 1 && smart[0].id === manual[0].id;
    }),
  );
  const first = await headline.textContent();
  await page.waitForFunction(
    (t) => document.querySelector('.spotlight h1').textContent !== t,
    first,
    {
      timeout: 12500,
    },
  );
  await button('Pause slideshow').click();
  await button('Previous film').click();
  assert.equal(await headline.textContent(), first);
  await button('Next film').click();
  assert.notEqual(await headline.textContent(), first);
  const bookmark = page.locator('.feature-actions [data-save]');
  await bookmark.click();
  assert.equal(await bookmark.getAttribute('aria-pressed'), 'true');
  await bookmark.click();
  await button('Play slideshow').click();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await button('Play slideshow').waitFor();
  for (const width of [320, 768, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await check();
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await check();
  await page.locator('[data-slide="1"]').click();
  await page.locator('.pick-times button:enabled').first().waitFor();
  if (process.env.STAFF_PREVIEW) {
    await page.waitForTimeout(2600);
    await page.screenshot({ path: process.env.STAFF_PREVIEW + '/home.png' });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await button('Showtimes').click();
  const programmeSlot = page.locator('.programme-list .screening:enabled').first();
  await programmeSlot.waitFor();
  assert.match(await programmeSlot.innerText(), /Adult from LKR .*Child from LKR/);
  assert.equal(await page.getByRole('heading', { name: 'Showtimes' }).count(), 1);
  const preview = async (name) => {
    await check();
    if (process.env.STAFF_PREVIEW) {
      await page.waitForTimeout(450);
      await page.screenshot({
        path: process.env.STAFF_PREVIEW + '/' + name + '-' + page.viewportSize().width + '.png',
      });
    }
  };
  for (const width of [320, 768, 1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await preview('showtimes');
  }
  const period = page.locator('.programme-filters select[aria-label=Time]');
  await period.selectOption({ label: 'Evening' });
  assert.ok((await page.locator('.programme-film').count()) > 0);
  assert.equal(
    await page.locator('.programme-film').filter({ hasText: 'The Last Ferry' }).count(),
    0,
  );
  await button('Clear filters').click();
  await programmeSlot.waitFor();
  await check();
  await button('Home').first().click();
  await page.locator('.spotlight h1').waitFor();
  await preview('homepage');
  await button('Quick booking').click();
  await button('By date').click();
  await page.locator('.quick-sheet .pick-days button').last().click();
  await page.locator('.quick-sheet .pick-times button:enabled').first().waitFor();
  assert.ok(
    await page.evaluate(() => {
      const day = document.querySelector('.quick-sheet .pick-days [aria-pressed=true]').textContent;
      const filmList = C.films.filter((f) => showsFor(f).length);
      return [...document.querySelector('#qfilm').options].every(
        (option) =>
          option.hidden ===
          !showsFor(filmList[Number(option.value)]).some((show) => dayName(show.date) === day),
      );
    }),
  );
  assert.equal(await page.locator('.quick-sheet .pick-days:first-child').count(), 1);
  await button('By movie').click();
  await page.locator('#qfilm').click();
  await page.locator('.choices button').first().click();
  await check();
  if (process.env.STAFF_PREVIEW)
    await page.screenshot({ path: process.env.STAFF_PREVIEW + '/quick.png' });
  await button('Find seats').click();
  await page.locator('.map').waitFor();
  await page.goBack();
  await headline.waitFor();
  await page.getByRole('button', { name: 'Movies', exact: true }).first().click();
  await preview('movies');
  for (const width of [320, 768, 1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await preview('movies');
  }
  await button('Now showing').click();
  await button('Filters').click();
  await page.locator('#sort').selectOption('az');
  await preview('filters');
  await page.locator('#apply-filters').click();
  await page.reload();
  assert.equal(await button('Now showing').getAttribute('aria-pressed'), 'true');
  await button('Remove Title A to Z').click();
  await page.locator('#find').fill('no such title in this cinema');
  await button('Show all movies').click();
  await page.locator('.card2').filter({ hasText: 'The Last Ferry' }).first().click();
  await page.locator('[data-left]:enabled').first().waitFor();
  await preview('film');
  await page.reload();
  await page.locator('[data-left]').first().click();
  await page.locator('.map').waitFor();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await preview('seats');
  }
  await button('Zoom in').click();
  assert.equal(
    await page
      .locator('.map button')
      .first()
      .evaluate((el) => el.offsetWidth),
    44,
  );
  await button('Reset view').click();
  await page.locator('[data-seat=B1]').click();
  await button('Undo last seat').click();
  assert.equal(await page.locator('[data-seat=B1]').getAttribute('aria-pressed'), 'false');
  await button('3D view').click();
  await page.frameLocator('#hall3d').locator('canvas').first().waitFor();
  await button('2D view').click();
  await page.locator('[data-seat=B1]').click();
  await page.locator('[data-seat=B2]').click();
  await button('Continue').click();
  await page.reload();
  await page.getByText('2 of 2 seats B1, B2', { exact: false }).waitFor();
  await button('Sign in to reserve').click();
  await page.locator('#em').fill('person3@example.invalid');
  await button('Send code').click();
  await page.locator('#otp').fill(challenge);
  await button('Sign in').click();
  await page.waitForURL('**/checkout');
  await page.getByText('2 of 2 seats B1, B2', { exact: false }).waitFor();
  await page.locator('.co-clock').waitFor();
  const expiry = await page.evaluate(() => S.expires);
  assert.ok(expiry);
  await page.reload();
  await page.locator('.co-clock').waitFor();
  assert.equal(await page.evaluate(() => S.expires), expiry);
  for (const width of [1440, 360]) {
    await page.setViewportSize({ width, height: 800 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  for (const result of ['pending', 'failed', 'success']) {
    await page.locator('[name=outcome]').selectOption(result);
    await button(result === 'pending' ? 'Confirm (test booking)' : 'Retry test payment').click();
    if (result !== 'success')
      await page.getByText('Test payment ' + result, { exact: false }).waitFor();
  }
  await page.waitForURL('**/booking/result');
  await page.getByRole('link', { name: 'Open ticket' }).click();
  await page.reload();
  await page.locator('.receipt').waitFor();
  await page.locator('.receipt .qr svg').waitFor();
  await page.getByText(/Seats B1, B2/).waitFor();
  for (const width of [1440, 360]) {
    await page.setViewportSize({ width, height: 800 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  const slot = (
    await root.query(
      'select film_id film,hall_id hall,(cs.today()+21)::text date from shows where id=(select show_id from bookings where code=$1)',
      [page.url().split('/').at(-1)],
    )
  ).rows[0];
  await users[1].query("select manage_cinema($1,'show',$2)", [
    org,
    { action: 'plan', slots: [{ ...slot, time: '14:00', duration: 120, format: '2D' }] },
  ]);
  await button('Change seats').click();
  await page.locator('.hm-grid [data-state=Current]').first().waitFor();
  assert.equal(await page.locator('.hm-grid [data-state=Current]').count(), 2);
  assert.equal(await page.locator('.swap [role=alert]').textContent(), '');
  assert.ok(await page.locator('.swap').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await button('3D view').click();
  await page.frameLocator('dialog iframe').locator('canvas').first().waitFor();
  await button('2D').click();
  await button('Best available').click();
  await page.locator('.remaining').getByText(/Held/).waitFor();
  await button('Preview from seat').click();
  await page.frameLocator('dialog iframe').locator('canvas').first().waitFor();
  await button('2D').click();
  await button('Confirm seat change').click();
  await page.locator('.swap').waitFor({ state: 'detached' });
  await page
    .getByText(/Ticket updated/)
    .first()
    .waitFor();
  await page.setViewportSize({ width: 1440, height: 900 });
  await button('Reschedule').click();
  await page.locator('.swap-show').last().click();
  await page.locator('.hm-grid button').first().waitFor();
  await button('Centre').click();
  await button('Review changes').click();
  await page.locator('.swap input').check();
  await button('Confirm reschedule').click();
  await page.locator('.swap').waitFor({ state: 'detached' });
  await page.locator('.receipt').waitFor();
  assert.equal(await button('Reschedule').count(), 0);
  await button('Show QR').click();
  await page.locator('dialog .qr svg').waitFor();
  await button('Close').click();
  const ticketDownload = page.waitForEvent('download');
  await button('Download PDF').click();
  assert.match((await ticketDownload).suggestedFilename(), /\.pdf$/);
  await page.goBack();
  await page.locator('.receipt').waitFor();
  await check();
  await page.getByRole('link', { name: 'My Bookings', exact: true }).click();
  await page.locator('#booking-list [data-tab]').first().waitFor();
  await page.locator('[data-tab=Past]').click();
  await page.locator('[data-tab=Upcoming]').click();
  await page.locator('#nm').fill('Taylor Lee');
  await page
    .locator('#photo-file')
    .setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: art });
  await button('Use photo').click();
  await page.locator('#preferences [name=seat]').selectOption('Premium');
  await page.locator('#profile-form button.play').click();
  await page.locator('#msg').getByText('Changes saved.').waitFor();
  await page.reload();
  await page.locator('#photo img').waitFor();
  assert.equal(await page.locator('#preferences [name=seat]').inputValue(), 'Premium');
  await page.locator('#remove-photo').click();
  await page.locator('#profile-form button.play').click();
  await page.locator('#msg').getByText('Changes saved.').waitFor();
  for (const width of [1440, 360]) {
    await page.setViewportSize({ width, height: 820 });
    await page.locator('#mast [data-n=account]:visible').first().click();
    await page.locator('.user-sheet .user-ticket').waitFor();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.user-sheet a[href="/admin"]').count(), 0);
    assert.ok(
      await page.locator('.user-sheet').evaluate((el) => el.clientWidth >= el.scrollWidth - 1),
    );
    if (process.env.STAFF_PREVIEW)
      await page.screenshot({ path: process.env.STAFF_PREVIEW + '/account-' + width + '.png' });
    if (width === 1440) await page.keyboard.press('Escape');
    else await page.locator('.user-sheet a[href="/account#preferences"]').click();
    await page.locator('.user-sheet').waitFor({ state: 'hidden' });
    await check();
  }
  await check();
  for (const path of ['/terms', '/privacy', '/help', '/refund-policy']) {
    await go(path);
    await page.getByText('DRAFT FOR REVIEW').waitFor();
    await check();
  }

  const shared = ['', '/bookings', '/check-in'];
  const management = [
    ...shared,
    '/films',
    '/halls',
    '/shows',
    '/pricing',
    '/banners',
    '/customers',
    '/reports',
    '/audit-logs',
  ];
  const owner = [
    ...management,
    '/staff',
    '/settings',
    '/branding',
    '/security',
    '/data-export',
    '/billing',
    '/subscription',
    '/integrations',
    '/delete-organization',
  ];
  const counter = [...shared, '/sales'];
  const expected = [owner, management, counter, []];
  for (const [i, allowed] of expected.entries()) {
    user = i;
    for (const path of [...owner, '/sales']) {
      await visit('/admin' + path);
      const permitted = allowed.includes(path);
      assert.equal(
        await page.locator('.desk-links').count(),
        Number(permitted),
        'user ' + i + ' route ' + path,
      );
      if (!permitted) {
        await page.getByText('Access denied').waitFor();
        continue;
      }
      const links = await page
        .locator('.desk-links a')
        .evaluateAll((links) => links.map((a) => a.pathname));
      const visible = allowed.filter(
        (x) =>
          !['/billing', '/subscription', '/integrations', '/delete-organization'].includes(x) ||
          x === path,
      );
      assert.deepEqual(links.sort(), visible.map((path) => '/admin' + path).sort());
      await check();
      await page.reload();
      await page.locator('#toggle-desk').waitFor();
      if (await page.locator('.desk.compact').count()) await button('Toggle sidebar').click();
      await page.locator('[aria-current="page"]').waitFor();
      assert.equal(
        await page.locator('[aria-current="page"]').getAttribute('href'),
        '/admin' + path,
      );
      await page.getByRole('link', { name: path ? 'Dashboard' : 'Bookings', exact: true }).click();
      await page.waitForURL('**/admin' + (path ? '' : '/bookings'));
      await page.goBack();
      await page.locator('[aria-current="page"]').waitFor({ state: 'attached' });
      assert.equal(new URL(page.url()).pathname, '/admin' + path);
      await check();
    }
  }
});
