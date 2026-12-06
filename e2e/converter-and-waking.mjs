// Regression checks for two first-impression problems:
//  1. Every entry point to the converter must load a real rate (the hero button
//     once opened the dialog without loading one and sat on "Loading rate").
//  2. When the free-tier API is asleep, say so after a few seconds instead of
//     looking frozen.
// Needs the web app running (default http://localhost:5173) and internet access
// for the public Frankfurter rate API.
import { chromium } from '@playwright/test';

const WEB = process.env.WEB || 'http://localhost:5173';
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + String(detail).slice(0, 160) : ''}`);
};

const browser = await chromium.launch();
try {
  for (const [label, open] of [
    ["hero 'Open the converter' button", page => page.locator('#hero-converter-cta').click()],
    ["nav 'Currency tools' button", page => page.locator('#open-currency-tools-nav').click()],
  ]) {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    await page.goto(WEB);
    await page.waitForTimeout(1200);
    await open(page);
    let badge = '';
    try {
      await page.waitForFunction(() => document.getElementById('rate-status')?.textContent?.trim() === 'Reference rate', null, { timeout: 15000 });
      badge = 'Reference rate';
    } catch {
      badge = await page.locator('#rate-status').innerText();
    }
    check(`${label} loads a reference rate`, badge === 'Reference rate', `badge="${badge}"`);
    await page.close();
  }

  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await page.route('**/api/auth/login', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    await new Promise(resolve => setTimeout(resolve, 7500)); // a sleeping server
    await route.fulfill({ status: 401, contentType: 'application/json', headers: cors, body: JSON.stringify({ error: 'Email or password is incorrect.' }) });
  });
  await page.goto(WEB);
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: /^Sign in$/ }).first().click();
  await page.locator('#auth-email').fill('someone@example.com');
  await page.locator('#auth-password').fill('password-123');
  await page.locator('#auth-submit').click();
  await page.waitForTimeout(2000);
  check('sign-in stays quiet for the first seconds', (await page.locator('#auth-error').innerText()) === '');
  await page.waitForTimeout(4000);
  const waking = await page.locator('#auth-error').innerText();
  check('a slow API is explained in the sign-in dialog', /Waking the server/.test(waking), waking);
  await page.waitForTimeout(3500);
  const final = await page.locator('#auth-error').innerText();
  check('the real result replaces the waking message', /incorrect/i.test(final), final);
} finally {
  await browser.close();
}
const failed = results.filter(ok => !ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
