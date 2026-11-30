import { chromium } from '@playwright/test';
import fs from 'fs';

const WEB = 'http://localhost:5173';
const API = 'http://localhost:4000';
fs.mkdirSync('e2e/screenshots', { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + String(detail).slice(0, 100) : ''}`);
};
const Shot = (p, n) => p.screenshot({ path: `e2e/screenshots/${n}.png` });
const near = (a, b, tol = 1) => Math.abs(Number(a) - Number(b)) <= tol;

const browser = await chromium.launch();
const errors = [];

async function newPage(viewport = { width: 1440, height: 900 }) {
  const page = await browser.newPage({ viewport });
  page.on('pageerror', e => errors.push(String(e).slice(0, 160)));
  return page;
}
async function ready(page) {
  await page.waitForFunction(() => document.documentElement.dataset.appReady === 'true', null, { timeout: 20000 });
}
async function openDashboard(page) {
  try {
    await page.click('.contact-btn', { timeout: 8000 });
  } catch {
    await page.goto(WEB + '/#dashboard', { waitUntil: 'domcontentloaded' });
    await ready(page);
  }
  await page.waitForSelector('#dashboard-view.open', { timeout: 10000 });
}
async function goView(page, view) {
  const group = ['budgets', 'goals', 'recurring'].includes(view) ? 'planning'
    : ['insights', 'pulse'].includes(view) ? 'analytics' : null;
  if (group) {
    const parent = page.locator(`.dash-global-nav [data-nav-group="${group}"]`);
    if (await parent.isVisible().catch(() => false)) {
      await parent.click();
      await page.waitForTimeout(120);
    }
  }
  const target = page.locator(`.dash-global-nav [data-view="${view}"], .dash-context-nav [data-view="${view}"]`).first();
  if (await target.isVisible().catch(() => false)) await target.click();
  else await page.evaluate(v => window.RovielShowView(v), view);
  await page.waitForTimeout(150);
}
async function login(page) {
  await page.evaluate(base => localStorage.setItem('roviel.api.base', base), API);
  await page.click('#auth-button');
  await page.waitForSelector('#auth-modal.open');
  await page.fill('#auth-email', 'demo@ledgerly.app');
  await page.fill('#auth-password', 'ledgerly123');
  await page.click('#auth-submit');
  await page.waitForFunction(() => document.querySelector('#cloud-status')?.textContent.includes('Cloud sync'), null, { timeout: 15000 });
  await page.waitForTimeout(2500);
}
async function api(page, path, options = {}) {
  return page.evaluate(async ({ path, options, API: apiBase }) => {
    const token = localStorage.getItem('roviel.api.token');
    const res = await fetch(apiBase + path, { ...options, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, ...(options.headers || {}) } });
    const text = await res.text();
    let body; try { body = JSON.parse(text); } catch { body = text; }
    return { status: res.status, body };
  }, { path, options, API });
}
const money = text => Number(String(text).replace(/[^0-9.-]/g, '')) || 0;

try {
  // ================= LANDING =================
  const page = await newPage();
  await page.goto(WEB, { waitUntil: 'domcontentloaded' });
  await ready(page);
  await page.waitForFunction(() => document.title.includes('Roviel') && document.querySelectorAll('.slide').length === 4, null, { timeout: 10000 }).catch(() => {});
  check('landing loads', (await page.title()).includes('Roviel'));
  check('4 story slides', (await page.locator('.slide').count()) === 4);
  check('sign-in visible on desktop', await page.locator('#open-auth-modal').isVisible());
  await Shot(page, '01-landing');

  // scroll snap = one scroll, one section
  await page.evaluate(() => window.scrollTo({ top: (document.documentElement.scrollHeight - window.innerHeight) * 0.2, behavior: 'instant' }));
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(300);
  await page.evaluate(() => window.dispatchEvent(new WheelEvent('wheel', { deltaY: 260, cancelable: true })));
  // Wait for the snap to settle instead of assuming how long it takes: on a
  // loaded runner the scroll animation can still be running at 1.4s, which
  // read as "landed at 0.23" even though it lands on 0.36 moments later.
  const readSnap = () => page.evaluate(() => window.scrollY / (document.documentElement.scrollHeight - window.innerHeight));
  let snap = await readSnap();
  let previous = -1;
  for (let i = 0; i < 40 && Math.abs(snap - previous) > 0.001; i++) {
    previous = snap;
    await page.waitForTimeout(100);
    snap = await readSnap();
  }
  check('one flick lands on the next story slide', Math.abs(snap - 0.36) < 0.04, 'ratio ' + snap.toFixed(3));
  await page.waitForFunction(() => document.querySelector('#slide-2-img')?.classList.contains('active'), null, { timeout: 5000 }).catch(() => {});
  check('overview preview appears', await page.locator('#slide-2-img').evaluate(el => el.classList.contains('active')));
  await page.evaluate(() => window.scrollTo({ top: (document.documentElement.scrollHeight - window.innerHeight) * 0.62, behavior: 'instant' }));
  await page.waitForTimeout(1100);
  await page.waitForFunction(() => document.querySelector('#slide-3-img')?.classList.contains('active'), null, { timeout: 5000 }).catch(() => {});
  check('activity preview appears', await page.locator('#slide-3-img').evaluate(el => el.classList.contains('active')));
  check('activity preview lists four entries', (await page.locator('#slide-3-img .preview-row').count()) === 4);
  await page.evaluate(() => window.scrollTo({ top: (document.documentElement.scrollHeight - window.innerHeight) * 0.94, behavior: 'instant' }));
  await page.waitForTimeout(1100);
  await page.waitForFunction(() => document.querySelector('#slide-4-img')?.classList.contains('active'), null, { timeout: 5000 }).catch(() => {});
  check('plan preview appears', await page.locator('#slide-4-img').evaluate(el => el.classList.contains('active')));
  check('plan preview lists three goals', (await page.locator('#slide-4-img .preview-goal').count()) === 3);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(900);

  // theme switch
  const themeBefore = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  await page.click('[data-theme-toggle]');
  await page.waitForTimeout(1400);
  const themeAfter = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  check('theme switch works', themeBefore !== themeAfter, `${themeBefore} -> ${themeAfter}`);
  check('theme switch error free', errors.length === 0, errors.slice(0, 2).join(' | '));
  const sceneBound = () => page.evaluate(() => {
    const canvas = document.querySelector('#webgl');
    return !!canvas && !!canvas.__rovielRenderer && canvas.__rovielRenderer.domElement === canvas;
  });
  check('coin scene survives theme switch', await sceneBound());
  await page.click('[data-theme-toggle]');
  await page.waitForTimeout(1300);
  check('coin scene survives theme round trip', await sceneBound());
  const remoteVisuals = await page.evaluate(() => [...performance.getEntriesByType('resource')].map(entry => entry.name).filter(name => /unpkg\.com/i.test(name)));
  check('visual runtime is self-hosted', remoteVisuals.length === 0, remoteVisuals.join(','));

  // ================= CONVERTER =================
  await page.click('#open-currency-tools-nav');
  await page.waitForSelector('#currency-result');
  await page.waitForFunction(() => !document.querySelector('#currency-result').textContent.includes('Loading'), null, { timeout: 20000 }).catch(() => {});
  let conv = await page.locator('#currency-result').innerText();
  if (/unavailable/i.test(conv)) { await page.click('#refresh-currency-rate').catch(() => {}); await page.waitForTimeout(4000); conv = await page.locator('#currency-result').innerText(); }
  check('converter computes', /EUR/.test(conv) && !/10,000,/.test(conv), conv.replace(/\n/g, ' ').slice(0, 48));
  await page.waitForFunction(() => document.querySelectorAll('#currency-from option').length >= 150, null, { timeout: 15000 }).catch(() => {});
  check('full currency directory', (await page.locator('#currency-from option').count()) >= 150, (await page.locator('#currency-from option').count()) + ' currencies');
  check('popular pairs rendered', (await page.locator('#currency-popular-list button').count()) === 12);

  // conversion maths must match the shown rate exactly
  await page.fill('#currency-amount', '250');
  await page.selectOption('#currency-from', 'USD');
  await page.selectOption('#currency-to', 'EUR');
  await page.waitForTimeout(4000);
  const facts = await page.locator('#currency-rate-facts').innerText();
  const rateMatch = facts.match(/1 USD = ([\d.]+) EUR/);
  const shown = await page.locator('#currency-result').innerText();
  const eurMatch = shown.match(/€([\d,.]+) EUR/);
  if (rateMatch && eurMatch) {
    const expected = 250 * Number(rateMatch[1]);
    const actual = Number(eurMatch[1].replace(/,/g, ''));
    check('conversion maths exact', near(expected, actual, 0.02), `expected ${expected.toFixed(2)}, got ${actual}`);
  } else check('conversion maths exact', false, 'could not read rate/result');

  // exotic pair (not a headline ECB currency in the local feed)
  await page.selectOption('#currency-from', 'AED');
  await page.selectOption('#currency-to', 'INR');
  await page.waitForTimeout(4500);
  const exotic = await page.locator('#currency-result').innerText();
  check('exotic pair converts', /INR/.test(exotic) && !/unavailable/i.test(exotic), exotic.replace(/\n/g, ' ').slice(0, 40));

  // same currency
  await page.selectOption('#currency-from', 'USD');
  await page.selectOption('#currency-to', 'USD');
  await page.waitForTimeout(2500);
  check('same-currency handled', (await page.locator('#rate-status').innerText()).toLowerCase().includes('same'));

  // swap
  await page.selectOption('#currency-from', 'EUR');
  await page.selectOption('#currency-to', 'GBP');
  await page.waitForTimeout(2500);
  await page.click('#currency-swap');
  await page.waitForTimeout(2500);
  const swapped = [await page.locator('#currency-from').inputValue(), await page.locator('#currency-to').inputValue()];
  check('swap flips pair', swapped[0] === 'GBP' && swapped[1] === 'EUR', swapped.join('/'));

  // search + popular chip
  await page.fill('#currency-search', 'rupee');
  await page.waitForTimeout(500);
  check('search filters currencies', (await page.locator('#currency-from option').count()) < 150);
  await page.fill('#currency-search', '');
  await page.locator('#currency-popular-list button', { hasText: 'USD / INR' }).click();
  await page.waitForTimeout(3500);
  check('popular pair chip works', (await page.locator('#currency-from').inputValue()) === 'USD' && (await page.locator('#currency-to').inputValue()) === 'INR');

  // quote tool: provider rate must never be auto-filled, maths must be right
  const providerBefore = await page.inputValue('#provider-rate');
  check('provider rate never auto-filled', providerBefore === '', `value="${providerBefore}"`);
  await page.fill('#provider-rate', '0.86');
  await page.fill('#fixed-fee', '2');
  await page.fill('#percentage-fee', '1');
  await page.fill('#fee-tax', '5');
  await page.waitForTimeout(900);
  const quote = await page.locator('#quote-results').innerText();
  check('quote breakdown renders', /net|received|reference|diff/i.test(quote), quote.replace(/\n/g, ' ').slice(0, 70));
  await Shot(page, '02-converter');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // ================= DASHBOARD (local demo) =================
  await page.click('.contact-btn');
  await page.waitForSelector('#dashboard-view.open');
  check('5 global navigation items', (await page.locator('.dash-global-nav [data-primary]').count()) === 5);
  check('8 dashboard views', (await page.locator('.dash-view').count()) === 8);
  for (const view of ['transactions', 'accounts', 'budgets', 'goals', 'recurring', 'insights', 'pulse']) {
    await goView(page, view);
    await page.waitForTimeout(320);
    const headline = await page.locator(`#view-${view} .view-head h1`).innerText().catch(() => '');
    check(`view "${view}" has a headline`, (await page.locator(`#view-${view}.active`).count()) === 1 && headline.length > 8, headline.slice(0, 34));
  }

  // add transaction -> exact delta
  await goView(page, 'overview');
  const beforeSpend = money(await page.locator('#total-expenses').evaluate(el => el.dataset.tickValue || el.textContent));
  await page.click('#open-transaction');
  const todayEntryDate = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  check('transaction date defaults to today', (await page.locator('#transaction-date').inputValue()) === todayEntryDate, await page.locator('#transaction-date').inputValue());
  const entryDate = await page.evaluate(() => {
    const d = new Date();
    d.setDate(Math.max(1, d.getDate() - 1));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  await page.fill('#transaction-name', 'E2E Flat 250');
  await page.fill('#transaction-amount', '250');
  await page.selectOption('#transaction-type', 'expense');
  await page.fill('#transaction-date', entryDate);
  await page.click('.tx-submit');
  await page.waitForTimeout(900);
  const afterSpend = money(await page.locator('#total-expenses').evaluate(el => el.dataset.tickValue || el.textContent));
  check('expense of 250 raises spending by exactly 250', near(afterSpend - beforeSpend, 250, 1), `${beforeSpend} -> ${afterSpend}`);
  check('latest activity previews the new entry', (await page.locator('#latest-activity-list').innerText()).includes('E2E Flat 250'));

  // the close button must work (regression: a cloned form used to kill it)
  await page.click('#open-transaction');
  await page.waitForTimeout(300);
  check('transaction modal opens', (await page.locator('#transaction-modal.open').count()) === 1);
  check('transaction modal uses native dialog semantics', await page.evaluate(() => { const modal = document.querySelector('#transaction-modal'); return modal.tagName === 'DIALOG' && modal.open; }));
  check('transaction modal focuses the first field', await page.evaluate(() => document.activeElement?.id) === 'transaction-name');
  await page.click('#close-transaction');
  await page.waitForTimeout(400);
  check('modal close button works', (await page.locator('#transaction-modal.open').count()) === 0);
  await page.click('#open-transaction');
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check('modal closes on Escape', (await page.locator('#transaction-modal.open').count()) === 0);

  // invalid input rejected with a message
  await page.click('#open-transaction');
  await page.fill('#transaction-name', '');
  await page.fill('#transaction-amount', '-5');
  await page.click('.tx-submit');
  await page.waitForTimeout(400);
  check('invalid transaction rejected', (await page.locator('#transaction-error').innerText()).length > 5, await page.locator('#transaction-error').innerText());
  await page.fill('#transaction-name', 'E2E date check');
  await page.fill('#transaction-amount', '5');
  await page.selectOption('#transaction-type', 'expense');
  await page.fill('#transaction-date', '');
  await page.click('.tx-submit');
  await page.waitForTimeout(400);
  check('missing transaction date rejected', (await page.locator('#transaction-error').innerText()).includes('Choose the date'), await page.locator('#transaction-error').innerText());
  await page.click('#close-transaction');
  await page.waitForTimeout(300);

  // delete the entry we just added
  await goView(page, 'transactions');
  await page.fill('#transaction-search', 'E2E Flat 250');
  await page.waitForTimeout(500);
  check('added entry is searchable', (await page.locator('#transaction-list').innerText()).includes('E2E Flat 250'));
  await page.locator('#transaction-list .dash-row .row-del:not([disabled])').first().click();
  await page.waitForTimeout(700);
  check('entry deleted', !(await page.locator('#transaction-list').innerText()).includes('E2E Flat 250'));

  // search + type filter
  await page.fill('#transaction-search', 'rent');
  await page.waitForTimeout(400);
  const searched = await page.locator('#transaction-list').innerText();
  check('search filters rows', searched.toLowerCase().includes('rent') && !searched.includes('Salad'));
  await page.selectOption('#transaction-filter', 'income');
  await page.waitForTimeout(400);
  const incomeOnly = await page.locator('#transaction-list').innerText();
  check('type filter works', !/Uber|Apartment rent|Groceries/.test(incomeOnly), incomeOnly.slice(0, 40));
  await page.selectOption('#transaction-filter', 'all');
  await page.fill('#transaction-search', '');
  await page.waitForTimeout(400);
  await page.selectOption('#transaction-sort', 'date-asc');
  await page.waitForTimeout(400);
  const oldestName = await page.locator('#transaction-list .dash-transaction-name').first().innerText();
  check('oldest-first sorting works', oldestName === 'Dinner with friends', oldestName);
  await page.selectOption('#transaction-sort', 'date-desc');
  await page.waitForTimeout(400);

  // formula-like descriptions must be neutralized in the CSV export
  await page.click('#open-transaction-2');
  await page.fill('#transaction-name', '=1+1');
  await page.fill('#transaction-amount', '1');
  await page.selectOption('#transaction-type', 'expense');
  await page.click('.tx-submit');
  await page.waitForTimeout(700);

  check('breakdown renders', (await page.locator('#category-breakdown').innerText()).includes('% of spending'));
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }).catch(() => null), page.click('#export-csv')]);
  check('export CSV downloads', !!download, download ? await download.suggestedFilename() : 'none');
  if (download) {
    const csv = fs.readFileSync(await download.path(), 'utf8').replace(/^\ufeff/, '');
    const header = csv.split(/\r?\n/)[0];
    check('CSV carries currency and minor units', /amount_minor/.test(header) && /currency/.test(header) && /home_amount/.test(header) && csv.includes(',INR,'), header);
    check('CSV neutralizes spreadsheet formulas', csv.includes("'=1+1") && !csv.includes(',=1+1,'), csv.split(/\r?\n/).find(line => line.includes('=1+1')) || 'formula row missing');
  }

  // ================= CLOUD MODE =================
  await login(page);
  await goView(page, 'overview');
  await page.waitForTimeout(900);
  const summary = await api(page, '/api/summary?months=6');
  check('summary endpoint returns', summary.status === 200 && summary.body.totals, JSON.stringify(summary.body.totals || {}).slice(0, 90));

  await page.click('#open-transaction');
  await page.waitForTimeout(300);
  const accountOptions = await page.locator('#transaction-account option').count();
  check('transaction dialog exposes the account selector', (await page.locator('#transaction-account-field').isVisible()) && accountOptions > 0, `${accountOptions} accounts`);
  const cloudToday = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  check('cloud transaction exposes the date control', (await page.locator('#transaction-date').isVisible()) && (await page.locator('#transaction-date').inputValue()) === cloudToday, await page.locator('#transaction-date').inputValue());
  await page.click('#close-transaction');

  // motion engine + React Bits islands
  const motion = await page.evaluate(() => window.__motion?.status?.());
  check('motion engine runs gsap, lenis and scroll triggers', !!motion && motion.gsap === true && motion.lenis === true && motion.triggers >= 2 && motion.reduced === false, JSON.stringify(motion));
  check('view headings use the clean rise reveal', (await page.locator('#view-overview .view-head h1.view-title-in').count()) === 1);
  check('clickspark engine layer present', (await page.locator('#bits-sparks').count()) === 1);

  // command palette navigates with the keyboard
  await page.click('#open-command');
  await page.waitForSelector('#command-palette.open');
  check('command palette uses dialog semantics', await page.evaluate(() => document.querySelector('#command-palette').getAttribute('role') === 'dialog' && !document.querySelector('#command-palette').hidden));
  await page.fill('#command-input', 'budget');
  await page.waitForTimeout(300);
  check('command palette filters commands', (await page.locator('#command-list .command-item').count()) >= 1 && (await page.locator('#command-list').innerText()).toLowerCase().includes('budget'));
  await page.keyboard.press('Enter');
  await page.waitForSelector('#view-budgets.active');
  await page.waitForFunction(() => document.querySelector('#command-palette').hidden, null, { timeout: 2000 });
  check('command palette opens the selected view', (await page.locator('#view-budgets.active').count()) === 1);
  check('command palette hides after running', await page.locator('#command-palette').isHidden());
  await goView(page, 'overview');
  await page.waitForSelector('#view-overview.active');
  await page.click('#open-command');
  await page.waitForSelector('#command-palette.open');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check('command palette closes on Escape', await page.locator('#command-palette').isHidden());

  let shownBalanceRaw = await page.locator('#total-balance').evaluate(el => ({ ds: el.dataset.tickValue, tc: el.textContent }));
  // A transient upstream FX failure renders the honest "unavailable" state —
  // reload once for a fresh quote window before judging.
  if (!/[\d]/.test(shownBalanceRaw.ds || shownBalanceRaw.tc)) {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await ready(page);
    await page.waitForTimeout(2000);
    shownBalanceRaw = await page.locator('#total-balance').evaluate(el => ({ ds: el.dataset.tickValue, tc: el.textContent }));
  }
  const shownBalance = money(shownBalanceRaw.ds || shownBalanceRaw.tc);
  check('balance matches server', near(shownBalance, summary.body.totals.balanceMajor, 2), `${shownBalance} vs ${summary.body.totals.balanceMajor.toFixed(0)}`);
  const shownIncome = money(await page.locator('#total-income').evaluate(el => el.dataset.tickValue || el.textContent));
  check('income matches server', near(shownIncome, summary.body.totals.incomeMajor, 2), `${shownIncome} vs ${summary.body.totals.incomeMajor.toFixed(0)}`);
  const shownSpend = money(await page.locator('#total-expenses').evaluate(el => el.dataset.tickValue || el.textContent));
  check('spending matches server', near(shownSpend, summary.body.totals.expenseMajor, 2), `${shownSpend} vs ${summary.body.totals.expenseMajor.toFixed(0)}`);

  // a failed cloud save must not fall through to the local demo ledger
  let blockCloudSave = true;
  await page.route('**/api/transactions', async route => {
    if (blockCloudSave && route.request().method() === 'POST') {
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'forced save failure' }) });
    } else {
      await route.continue();
    }
  });
  await page.click('#open-transaction');
  await page.fill('#transaction-name', 'Cloud failure E2E');
  await page.fill('#transaction-amount', '42');
  await page.click('.tx-submit');
  await page.waitForTimeout(700);
  const cloudError = await page.locator('#transaction-error').innerText();
  check('cloud save failure is explicit', /Cloud save failed/.test(cloudError), cloudError);
  check('cloud save failure does not write locally', !(await page.locator('#transaction-list').innerText()).includes('Cloud failure E2E'));
  blockCloudSave = false;
  await page.unroute('**/api/transactions');
  await page.click('#close-transaction');
  await page.waitForTimeout(300);

  // chart reflects the real months
  const cols = await page.locator('.chart-col').count();
  check('chart renders one column per month', cols === summary.body.months.length, `${cols} vs ${summary.body.months.length}`);
  await page.locator('.chart-col').nth(3).dispatchEvent('mouseenter');
  await page.waitForTimeout(400);
  const tip = await page.locator('#chart-tooltip').innerText();
  const tipMonth = summary.body.months[3];
  check('chart tooltip shows the real month', tip.includes('In') && tip.includes(String(Math.round(tipMonth.income)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')), tip.replace(/\n/g, ' ').slice(0, 60));
  const cloudLedger = (await api(page, '/api/transactions')).body;
  const expectedMonthRows = cloudLedger.filter(t => String(t.bookedAt).slice(0, 10).startsWith(tipMonth.key)).length;
  const monthCol = page.locator('.chart-col').nth(3);
  await monthCol.dispatchEvent('click');
  await page.waitForTimeout(600);
  check('chart month selection filters', (await page.locator('#chart-selection').innerText()).includes(tipMonth.key), await page.locator('#chart-selection').innerText());
  check('month click opens the Transactions tab with a filter chip', (await page.evaluate(() => document.querySelector('.dash-view.active')?.id)) === 'view-transactions' && !(await page.locator('#month-filter-chip').isHidden()), await page.evaluate(() => document.querySelector('.dash-view.active')?.id));
  const monthRows = await page.locator('#transaction-list .dash-row:not(.head)').count();
  check('chart month filters the activity list', monthRows === expectedMonthRows && monthRows > 0, `${monthRows} rows vs ${expectedMonthRows} expected`);
  check('selected chart month is visibly pressed', (await monthCol.getAttribute('aria-pressed')) === 'true');
  await monthCol.dispatchEvent('click');
  await page.waitForTimeout(600);
  const resetRows = await page.locator('#transaction-list .dash-row:not(.head)').count();
  check('clearing the chart month restores the list', resetRows === cloudLedger.length && resetRows > monthRows, `${monthRows} -> ${resetRows}`);
  // The month click navigates to Transactions, so return to Overview before
  // exercising the chart's range controls again.
  await page.click('.dash-global-nav [data-view="overview"]');
  await page.waitForTimeout(500);
  await page.click('[data-range="12"]');
  await page.waitForTimeout(1800);
  check('chart range switch works', (await page.locator('.chart-col').count()) === 12, (await page.locator('.chart-col').count()) + ' columns');
  await page.click('[data-range="6"]');
  await page.waitForTimeout(1500);

  // metric cards open the detail drawer with real numbers
  await page.click('[data-metric="expense"]');
  await page.waitForTimeout(700);
  const drawerText = await page.locator('#drawer-body').innerText();
  check('spending drawer opens with categories', (await page.locator('#detail-drawer.open').count()) === 1 && drawerText.includes('Housing'), drawerText.replace(/\n/g, ' ').slice(0, 60));
  await Shot(page, '03-drawer');
  await page.click('#drawer-close');
  await page.waitForTimeout(400);
  check('drawer closes', (await page.locator('#detail-drawer.open').count()) === 0);
  check('drawer returns focus to the spending card', await page.evaluate(() => document.activeElement?.closest?.('[data-metric="expense"]')?.dataset.metric === 'expense'));

  // budgets: exact percentage maths
  await goView(page, 'budgets');
  await page.waitForTimeout(900);
  const budgetRows = await page.locator('#budget-list .budget-row').count();
  check('budgets render as rows', budgetRows === summary.body.budgets.length, `${budgetRows} rows`);
  const firstBudget = summary.body.budgets[0];
  const budgetText = await page.locator('#budget-list .budget-row').first().innerText();
  check('budget shows spent of limit', budgetText.includes(String(Math.round(firstBudget.spentMajor)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')) || budgetText.includes(String(Math.round(firstBudget.spentMajor))), budgetText.replace(/\n/g, ' ').slice(0, 70));
  check('budget percentage is exact', budgetText.includes(`${firstBudget.pct}%`), budgetText.replace(/\n/g, ' ').slice(0, 70));
  const expectedBudgetMonth = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
  check('budget month defaults to the current month', (await page.locator('#new-budget-month').inputValue()) === expectedBudgetMonth, await page.locator('#new-budget-month').inputValue());
  const existingBudgetCategory = await page.locator('#budget-list .budget-row strong').first().innerText().catch(() => '');
  check('budget category suggestions use ledger data', existingBudgetCategory.length > 0 && (await page.locator('#budget-category-suggestions option').allInnerTexts()).includes(existingBudgetCategory.trim()), existingBudgetCategory);

  // create a budget with an exact limit and verify the reported number
  const cat = 'E2E Cat ' + Date.now().toString(36);
  await page.fill('#new-budget-cat', cat);
  await page.fill('#new-budget-limit', '2000');
  await page.click('#add-budget');
  await page.waitForTimeout(1800);
  const created = await api(page, '/api/budgets');
  const raw = created.body.find(b => b.category === cat);
  check('created budget limit is exactly 2000', raw && raw.limitMinor === '200000', raw ? raw.limitMinor : 'not found');
  const createdProgress = (await api(page, '/api/summary')).body.budgets.find(b => b.category === cat);
  check('new budget starts at 0%', !!createdProgress && createdProgress.spentMajor === 0 && createdProgress.pct === 0, createdProgress ? `${createdProgress.spentMajor} / ${createdProgress.pct}%` : 'missing from summary');
  check('new budget reports the exact limit', !!createdProgress && createdProgress.limitMajor === 2000, createdProgress ? String(createdProgress.limitMajor) : 'n/a');

  // goal contribution must add exactly the contributed amount
  await goView(page, 'goals');
  await page.waitForTimeout(900);
  const goalRow = page.locator('#goal-list .goal-row', { hasText: 'Emergency fund' });
  const goalBefore = money((await goalRow.innerText()).split('of')[0]);
  const goalId = await goalRow.locator('[data-goal]').getAttribute('data-goal');
  await goalRow.locator(`[data-contrib="${goalId}"]`).fill('1000');
  await goalRow.locator('[data-goal]').click();
  await page.waitForTimeout(2600);
  const goalAfter = money((await page.locator('#goal-list .goal-row', { hasText: 'Emergency fund' }).innerText()).split('of')[0]);
  check('goal contribute adds exactly 1000', near(goalAfter - goalBefore, 1000, 1), `${goalBefore} -> ${goalAfter}`);

  // goals can be created, edited and deleted from the dashboard
  const goalTitle = 'E2E Goal ' + Date.now().toString(36);
  await page.fill('#new-goal-title', goalTitle);
  await page.fill('#new-goal-target', '5000');
  await page.fill('#new-goal-deadline', '2030-01-15');
  await page.click('#add-goal');
  await page.waitForTimeout(2000);
  const newGoalRow = page.locator('#goal-list .goal-row', { hasText: goalTitle });
  check('created goal is visible', (await newGoalRow.count()) === 1);
  check('goal deadline is shown', (await newGoalRow.innerText()).includes('2030'), await newGoalRow.innerText());
  const prompts = ['E2E Goal edited', '7500'];
  const answerPrompts = async dialog => { await dialog.accept(prompts.shift() ?? ''); };
  page.on('dialog', answerPrompts);
  await newGoalRow.locator('[data-goal-edit]').click();
  await page.waitForTimeout(2200);
  page.off('dialog', answerPrompts);
  const editedGoalRow = page.locator('#goal-list .goal-row', { hasText: 'E2E Goal edited' });
  check('goal edit updates title and target', (await editedGoalRow.count()) === 1 && (await editedGoalRow.innerText()).includes('7,500'), (await editedGoalRow.innerText()).replace(/\n/g, ' ').slice(0, 90));
  page.once('dialog', dialog => dialog.accept());
  await editedGoalRow.locator('[data-goal-del]').click();
  await page.waitForTimeout(2200);
  check('goal delete removes the row', (await page.locator('#goal-list .goal-row', { hasText: 'E2E Goal edited' }).count()) === 0);

  // recurring post creates exactly one transaction
  await goView(page, 'recurring');
  await page.waitForTimeout(900);
  const txCountBefore = (await api(page, '/api/transactions')).body.length;
  await page.locator('[data-rec]').first().click();
  await page.waitForTimeout(2200);
  const txCountAfter = (await api(page, '/api/transactions')).body.length;
  check('recurring posts exactly one transaction', txCountAfter === txCountBefore + 1, `${txCountBefore} -> ${txCountAfter}`);

  // transfer: choose accounts, preview the FX, then verify both linked legs
  await goView(page, 'accounts');
  await page.waitForTimeout(900);
  const allAccounts = (await api(page, '/api/accounts')).body;
  const firstAccountButton = page.locator('[data-account-detail]').first();
  const firstAccountName = ((await firstAccountButton.getAttribute('aria-label')) || '').replace(/^Open /, '').replace(/ account details$/, '');
  await firstAccountButton.click();
  await page.waitForFunction(expected => document.querySelector('#drawer-title')?.innerText === expected, firstAccountName, { timeout: 4000 });
  check('account detail opens with balances', (await page.locator('#drawer-body').innerText()).includes('Available balance'), await page.locator('#drawer-title').innerText());
  await page.click('#drawer-close');
  await page.waitForTimeout(400);
  const transferSource = allAccounts.find(a => a.currency === 'INR');
  const transferTarget = allAccounts.find(a => a.currency === 'USD');
  await page.selectOption('#transfer-from', transferSource.id);
  await page.selectOption('#transfer-to', transferTarget.id);
  await page.fill('#transfer-amount', '100');
  await page.waitForFunction(() => /1 INR = [\d.]+ USD/.test(document.getElementById('transfer-preview')?.innerText || ''), null, { timeout: 12000 }).catch(() => {});
  const preview = await page.locator('#transfer-preview').innerText();
  check('transfer preview shows the live pair', /1 INR = [\d.]+ USD/.test(preview), preview.slice(0, 90));
  const accountsBefore = (await api(page, '/api/summary')).body.accounts;
  await page.click('#do-transfer');
  await page.waitForTimeout(3000);
  const accountsAfter = (await api(page, '/api/summary')).body.accounts;
  const srcBefore = accountsBefore.find(a => a.id === transferSource.id), srcAfter = accountsAfter.find(a => a.id === transferSource.id);
  check('transfer debits the source account exactly', near(srcBefore.balanceMajor - srcAfter.balanceMajor, 100, 0.01), `${srcBefore.balanceMajor} -> ${srcAfter.balanceMajor}`);
  const dstBefore = accountsBefore.find(a => a.id === transferTarget.id), dstAfter = accountsAfter.find(a => a.id === transferTarget.id);
  check('transfer credits the destination account', dstAfter.balanceMajor > dstBefore.balanceMajor, `${dstBefore.balanceMajor} -> ${dstAfter.balanceMajor}`);
  const ledgerAfterTransfer = (await api(page, '/api/transactions')).body;
  const crossLeg = ledgerAfterTransfer.find(t => t.kind === 'transfer_out' && t.accountId === transferSource.id && t.transfer && t.transfer.toAccount.id === transferTarget.id);
  check('transfer stores the exact FX quote', !!crossLeg && Number(crossLeg.transfer.rate) > 0 && crossLeg.transfer.rateDate, crossLeg ? `${crossLeg.transfer.rate} @ ${crossLeg.transfer.rateDate}` : 'missing');
  check('transfer stores both linked minor amounts', !!crossLeg && BigInt(crossLeg.transfer.sentMinor) === BigInt(crossLeg.amountMinor) && BigInt(crossLeg.transfer.receivedMinor) > 0n, crossLeg ? `${crossLeg.transfer.sentMinor} -> ${crossLeg.transfer.receivedMinor}` : 'missing');
  await goView(page, 'transactions');
  await page.waitForTimeout(1000);
  const transferRow = page.locator('#transaction-list .dash-row', { hasText: `Transfer to ${transferTarget.name}` }).first();
  await transferRow.click();
  await page.waitForTimeout(400);
  const transferDetail = await page.locator('#drawer-body').innerText();
  check('transfer detail opens with rate and received amount', (await page.locator('#drawer-title').innerText()) === 'Transfer details' && /Exchange rate/.test(transferDetail) && /Received/.test(transferDetail), transferDetail.replace(/\n/g, ' ').slice(0, 110));
  await page.click('#drawer-close');

  // insights cards open evidence
  await goView(page, 'insights');
  await page.waitForTimeout(1000);
  check('insight cards render', (await page.locator('.insight-card').count()) >= 3, (await page.locator('.insight-card').count()) + ' cards');
  check('every insight has evidence', (await page.locator('.insight-card .insight-more').allInnerTexts()).every(t => /Evidence \d+ entr|Open breakdown/.test(t)));
  await page.locator('.insight-card').first().click();
  await page.waitForTimeout(700);
  check('insight opens evidence drawer', (await page.locator('#detail-drawer.open').count()) === 1, (await page.locator('#drawer-body').innerText()).replace(/\n/g, ' ').slice(0, 60));
  await page.click('#drawer-close');
  await page.waitForTimeout(400);

  // pulse
  await goView(page, 'pulse');
  await page.waitForTimeout(2500);
  const hist = await api(page, '/api/fx/history?base=USD&quote=EUR&days=30');
  const histPoints = Object.keys((hist && hist.body && hist.body.rates) || {}).length;
  check('fx history returns daily points', hist.status === 200 && histPoints >= 15, histPoints + ' points');
  check('pulse tiles render', (await page.locator('.pulse-tile').count()) === 4);
  check('pulse shows a rate', /FRESH|STALE/.test(await page.locator('#pulse-list').innerText()));
  check('pulse chart renders the history', (await page.locator('#pulse-chart svg').count()) === 1 && (await page.locator('#pulse-chart-meta').innerText()).includes('High'));
  const pulseBefore = await page.locator('#pulse-detail').innerText();
  await page.locator('#pulse-chart').focus();
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(250);
  const pulseAfter = await page.locator('#pulse-detail').innerText();
  check('pulse chart supports keyboard inspection', pulseAfter !== pulseBefore && (await page.locator('#pulse-tooltip').isVisible()), pulseAfter.slice(0, 80));
  check('pulse names the source and freshness', /Source: (Frankfurter|wide-coverage)/.test(await page.locator('#pulse-caption').innerText()), await page.locator('#pulse-caption').innerText());
  await Shot(page, '04-pulse');

  // custom select + bank suggestions
  await goView(page, 'accounts');
  await page.waitForTimeout(800);
  await page.locator('#new-account-name').click();
  await page.waitForTimeout(400);
  check('bank suggestions appear', (await page.locator('.suggest-item').count()) > 3, (await page.locator('.suggest-item').count()) + ' banks');
  await page.fill('#new-account-name', 'hdf');
  await page.waitForTimeout(400);
  check('bank suggestions filter', (await page.locator('.suggest-item').count()) === 1, (await page.locator('.suggest-item').allInnerTexts()).join(','));

  // cleanup: remove the budget created by the test (and prove deletion works)
  await goView(page, 'budgets');
  await page.waitForTimeout(900);
  const e2eRow = page.locator('#budget-list .budget-row', { hasText: cat });
  check('test budget is visible before cleanup', (await e2eRow.count()) === 1);
  await e2eRow.locator('[data-budget-del]').click();
  await page.waitForTimeout(2000);
  check('budget delete removes it', (await api(page, '/api/budgets')).body.every(b => b.category !== cat));
  check('budgets view no longer shows the test budget', !(await page.locator('#budget-list').innerText()).includes(cat));

  // cloud CSV export keeps three-decimal currencies intact and comes from the full export endpoint
  const kwdAccount = await api(page, '/api/accounts', { method: 'POST', body: JSON.stringify({ name: 'KWD E2E', currency: 'KWD', openingMajor: 0 }) });
  check('KWD account created for export', kwdAccount.status === 201, kwdAccount.status);
  const kwdEntry = await api(page, '/api/transactions', { method: 'POST', body: JSON.stringify({ accountId: kwdAccount.body.id, kind: 'expense', amountMajor: 1.234, note: 'KWD precision E2E', category: 'Other' }) });
  check('KWD entry stores three decimals', kwdEntry.status === 201 && kwdEntry.body.amountMinor === '-1234', kwdEntry.body.amountMinor);
  await page.evaluate(() => window.RovielCloud.loadCloud());
  await goView(page, 'transactions');
  await page.waitForTimeout(800);
  const [cloudDownload] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }).catch(() => null), page.click('#export-csv')]);
  check('cloud CSV downloads', !!cloudDownload, cloudDownload ? await cloudDownload.suggestedFilename() : 'none');
  if (cloudDownload) {
    const cloudCsv = fs.readFileSync(await cloudDownload.path(), 'utf8').replace(/^\ufeff/, '');
    check('CSV preserves KWD precision and minor units', cloudCsv.includes('KWD precision E2E') && cloudCsv.includes(',-1.234,KWD,-1234,'), cloudCsv.split(/\r?\n/).find(line => line.includes('KWD precision E2E')) || 'missing row');
  }

  // sign out
  await page.click('#auth-button');
  await page.waitForTimeout(900);
  check('sign out clears the sync pills', await page.locator('#cloud-status').isHidden());
  await page.close();

  // ================= MOBILE =================
  const mob = await newPage({ width: 390, height: 844 });
  await mob.goto(WEB, { waitUntil: 'domcontentloaded' });
  await ready(mob);
  const mobileLanding = await mob.evaluate(() => {
    const title = document.querySelector('#title-1').getBoundingClientRect();
    const dashboard = document.querySelector('.contact-btn').getBoundingClientRect();
    const convert = document.querySelector('#open-currency-tools-mobile').getBoundingClientRect();
    return { titleRight: title.right, dashboardRight: dashboard.right, convertRight: convert.right, width: innerWidth };
  });
  check('mobile: landing headline stays in view', mobileLanding.titleRight <= mobileLanding.width + 1, `${Math.round(mobileLanding.titleRight)}/${mobileLanding.width}`);
  check('mobile: landing primary actions stay in view', mobileLanding.dashboardRight <= mobileLanding.width + 1 && mobileLanding.convertRight <= mobileLanding.width + 1, `${Math.round(mobileLanding.convertRight)}/${Math.round(mobileLanding.dashboardRight)}`);
  await openDashboard(mob);
  check('mobile: sidebar hidden', !(await mob.locator('.dash-sidebar').isVisible()));
  check('mobile: bottom navigation visible', await mob.locator('.mobile-nav').isVisible());
  check('mobile: back to story remains reachable', await mob.locator('[data-close-dashboard]').last().isVisible());
  const mobileTopbar = await mob.evaluate(() => {
    const bar = document.querySelector('.dash-topbar');
    const account = document.querySelector('#cloud-account');
    return { scrollWidth: bar.scrollWidth, clientWidth: bar.clientWidth, accountHidden: account?.closest('.select')?.hidden === true };
  });
  check('mobile: topbar does not clip controls', mobileTopbar.scrollWidth <= mobileTopbar.clientWidth + 1, `${mobileTopbar.scrollWidth}/${mobileTopbar.clientWidth}`);
  check('mobile: inactive account selector is hidden', mobileTopbar.accountHidden);
  await mob.click('#mobile-more-toggle');
  await mob.locator('#mobile-more-sheet [data-view="goals"]').click();
  await mob.waitForTimeout(400);
  check('mobile: more menu switches view', (await mob.locator('#view-goals.active').count()) === 1);
  const mobileThemeBefore = await mob.evaluate(() => document.documentElement.getAttribute('data-theme'));
  await mob.click('#mobile-more-toggle');
  await mob.click('#mobile-theme-toggle');
  await mob.waitForTimeout(700);
  check('mobile: theme control works from the more menu', (await mob.evaluate(() => document.documentElement.getAttribute('data-theme'))) !== mobileThemeBefore && (await mob.locator('#mobile-more-sheet').isHidden()));
  await Shot(mob, '05-mobile');
  await mob.close();

  // ================= OFFLINE =================
  const off = await newPage();
  await off.route('**/api/**', route => route.abort());
  await off.goto(WEB, { waitUntil: 'domcontentloaded' });
  await ready(off);
  await off.waitForTimeout(2500);
  await openDashboard(off);
  // Wait until the value is BOTH in textContent and actually readable via
  // innerText — the local ledger renders in two passes offline.
  const offBal = await off
    .waitForFunction(() => {
      const el = document.getElementById('total-balance');
      return !!el && el.textContent?.length > 1 && !!el.innerText && el.innerText.length > 1;
    }, null, { timeout: 12000 })
    .then(() => off.locator('#total-balance').innerText())
    .catch(() => '');
  check('offline: dashboard still opens', offBal.trim().length > 1, `text="${offBal.slice(0, 24)}"`);
  await off.click('#open-transaction');
  await off.fill('#transaction-name', 'Offline entry');
  await off.fill('#transaction-amount', '99');
  await off.click('.tx-submit');
  await off.waitForTimeout(700);
  check('offline: local save works', (await off.locator('#transaction-list').innerText()).includes('Offline entry'));
  await off.close();
  // ================= AUTH HARDENING =================
  const auth = await newPage();
  await auth.goto(WEB, { waitUntil: 'domcontentloaded' });
  await ready(auth);
  await openDashboard(auth);
  await login(auth);
  const logout = await api(auth, '/api/auth/logout', { method: 'POST' });
  check('auth: logout succeeds', logout.status === 200, logout.status);
  const revoked = await api(auth, '/api/summary?months=1');
  check('auth: revoked token rejected', revoked.status === 401, revoked.status);
  const codes = [];
  for (let i = 0; i < 12; i++) {
    codes.push(await auth.evaluate(async (apiBase) => {
      const res = await fetch(apiBase + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'limit-test@ledgerly.app', password: 'wrong-password' }) });
      return res.status;
    }, API));
  }
  check('auth: failed logins rate-limited', codes.includes(429), codes.join(','));
  await auth.close();

  // ================= ACCOUNT RECOVERY UI =================
  const recovery = await newPage();
  await recovery.goto(WEB + '/?reset=e2e-invalid-reset-token', { waitUntil: 'domcontentloaded' });
  await ready(recovery);
  await recovery.waitForSelector('#auth-modal.open');
  check('auth modal uses native dialog semantics', await recovery.evaluate(() => { const modal = document.querySelector('#auth-modal'); return modal.tagName === 'DIALOG' && modal.open; }));
  check('recovery: reset link opens the reset form', (await recovery.locator('#auth-title').innerText()) === 'Choose a new password');
  check('recovery: reset token removed from the URL', !recovery.url().includes('reset='));
  await recovery.fill('#auth-password', 'new-password-456');
  await recovery.fill('#auth-password-confirm', 'new-password-457');
  await recovery.click('#auth-submit');
  check('recovery: mismatched passwords rejected', (await recovery.locator('#auth-error').innerText()).includes('do not match'));
  await recovery.fill('#auth-password-confirm', 'new-password-456');
  await recovery.click('#auth-submit');
  await recovery.waitForFunction(() => /invalid or has expired/i.test(document.querySelector('#auth-error')?.textContent || ''), null, { timeout: 10000 });
  check('recovery: invalid reset token rejected', (await recovery.locator('#auth-error').innerText()).includes('invalid or has expired'));
  await recovery.click('#auth-close');
  await recovery.click('#open-auth-modal');
  await recovery.click('#auth-forgot');
  check('recovery: forgot-password form opens', (await recovery.locator('#auth-title').innerText()) === 'Reset your password');
  await recovery.fill('#auth-email', `missing-e2e-${Date.now()}@example.com`);
  await recovery.click('#auth-submit');
  await recovery.waitForFunction(() => /reset link/i.test(document.querySelector('#auth-error')?.textContent || ''), null, { timeout: 10000 });
  check('recovery: forgot response is non-enumerating', (await recovery.locator('#auth-error').innerText()).includes('If that email is registered'));
  await recovery.click('#auth-signup');
  check('recovery: back to sign in works', (await recovery.locator('#auth-title').innerText()) === 'Sign in to Roviel');
  await recovery.close();

  // ================= RECOVERY CODES =================
  const recEmail = `recovery-e2e-${Date.now()}@example.com`;
  const recOldPassword = 'recovery-old-123';
  const recNewPassword = 'recovery-new-456';
  const recSignup = await fetch(API + '/api/auth/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: recEmail, password: recOldPassword }) });
  check('recovery: test account created', recSignup.status === 200, recSignup.status);
  const recPage = await newPage();
  await recPage.goto(WEB, { waitUntil: 'domcontentloaded' });
  await ready(recPage);
  await openDashboard(recPage);
  await recPage.click('#auth-button');
  await recPage.waitForSelector('#auth-modal.open');
  await recPage.fill('#auth-email', recEmail);
  await recPage.fill('#auth-password', recOldPassword);
  await recPage.click('#auth-submit');
  await recPage.waitForFunction(() => document.querySelector('#cloud-status')?.textContent.includes('Cloud sync'), null, { timeout: 20000 });
  await recPage.waitForTimeout(1200);
  await goView(recPage, 'accounts');
  await recPage.waitForTimeout(700);
  await recPage.fill('#recovery-generate-password', recOldPassword);
  recPage.once('dialog', dialog => dialog.accept());
  await recPage.click('#generate-recovery-codes');
  await recPage.waitForFunction(() => document.querySelectorAll('#recovery-code-list code').length === 10, null, { timeout: 10000 });
  const recoveryCodes = await recPage.locator('#recovery-code-list code').allInnerTexts();
  check('recovery: ten single-use codes generated', recoveryCodes.length === 10 && recoveryCodes.every(code => code.startsWith('ROV-')), recoveryCodes.length + ' codes');
  await recPage.click('#auth-button');
  await recPage.waitForTimeout(600);
  check('recovery: signing out hides the codes', await recPage.locator('#recovery-codes-output').isHidden());
  await recPage.click('#auth-button');
  await recPage.waitForSelector('#auth-modal.open');
  await recPage.click('#auth-forgot');
  check('recovery: saved-code option is available', await recPage.locator('#auth-use-recovery').isVisible());
  await recPage.click('#auth-use-recovery');
  check('recovery: saved-code form opens', (await recPage.locator('#auth-title').innerText()) === 'Use a recovery code');
  await recPage.fill('#auth-email', recEmail);
  await recPage.fill('#auth-recovery-code', recoveryCodes[0]);
  await recPage.fill('#auth-password', recNewPassword);
  await recPage.fill('#auth-password-confirm', recNewPassword);
  await recPage.click('#auth-submit');
  await recPage.waitForFunction(() => /Password updated/.test(document.querySelector('#auth-error')?.textContent || ''), null, { timeout: 10000 });
  check('recovery: code resets the password', (await recPage.locator('#auth-error').innerText()).includes('Password updated'));
  await recPage.fill('#auth-email', recEmail);
  await recPage.fill('#auth-password', recNewPassword);
  await recPage.click('#auth-submit');
  await recPage.waitForFunction(() => document.querySelector('#cloud-status')?.textContent.includes('Cloud sync'), null, { timeout: 20000 });
  check('recovery: new password signs in', (await recPage.locator('#cloud-status').innerText()).includes('Cloud sync'));
  const refreshRotate = await recPage.evaluate(async () => {
    const refresh = localStorage.getItem('roviel.api.refresh');
    if (!refresh) return 'missing';
    const res = await fetch((window.RovielAPI?.base || '') + '/api/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: refresh }) });
    if (!res.ok) return 'fail ' + res.status;
    const body = await res.json();
    localStorage.setItem('roviel.api.token', body.token);
    localStorage.setItem('roviel.api.refresh', body.refreshToken);
    return body.refreshToken !== refresh ? 'rotated' : 'static';
  });
  check('refresh token rotates on use', refreshRotate === 'rotated', refreshRotate);
  const recDelete = await api(recPage, '/api/auth/account', { method: 'DELETE', body: JSON.stringify({ password: recNewPassword, confirm: 'DELETE' }) });
  check('recovery: test account cleaned up', recDelete.status === 200, recDelete.status);
  await recPage.close();
} catch (e) {
  console.log('SUITE ABORT:', String(e).slice(0, 400));
}

check('no uncaught page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter(r => !r.ok);
console.log(`\n==== ${results.length - failed.length}/${results.length} passed ====`);
if (failed.length) console.log('FAILED:\n - ' + failed.map(f => `${f.name} (${f.detail})`).join('\n - '));
process.exit(failed.length ? 1 : 0);
