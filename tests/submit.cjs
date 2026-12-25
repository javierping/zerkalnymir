// Run against the explicitly selected TEST instance. Never alters the static site.
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const api = process.env.TEST_API || "http://127.0.0.1:8080";
const origin = "http://127.0.0.1:8132";
const script = fs.readFileSync(path.join(__dirname, "../applications.js"), "utf8")
  .replace(/const API_BASE_URL = .*?;/, "const API_BASE_URL = " + JSON.stringify(api) + ";")
  .replace(/const CONSENT_VERSION = .*?;/, 'const CONSENT_VERSION = "test-1";');

async function fill(page) {
  await page.fill("[name=name]", "Тестовый родитель");
  await page.fill("[name=age]", "8");
  await page.fill("[name=phone]", "8 (000) 000-00-00");
  await page.fill("[name=message]", "Тест");
}
async function run(browser) {
  const page = await browser.newPage({reducedMotion:"reduce", viewport:{width:390,height:844}});
  page.setDefaultTimeout(18000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", r => {
    if (r.url().endsWith("/api/applications")) console.log("HTTP", r.status());
  });
  await page.route("**/applications.js", route => route.fulfill({contentType:"text/javascript", body:script}));
  await page.goto(origin+"/#contact");
  const button = page.locator(".submit");
  await button.click();
  assert.equal(await page.locator("[aria-invalid]").getAttribute("name"), "name");
  await fill(page);
  await button.click();
  assert.equal(await page.locator("[aria-invalid]").getAttribute("name"), "consent");
  await page.check("[name=consent]");
  await page.fill("[name=age]", "17");
  await button.click();
  assert.equal(await page.locator("[aria-invalid]").getAttribute("name"), "age");
  await page.fill("[name=age]", "8");
  const requests = [];
  page.on("request", r => {
    if (r.method()==="POST") requests.push(r.postDataJSON().idempotency_key);
  });
  await button.evaluate(b => {b.click(); b.click();});
  await page.locator(".success[open],.manual:not([hidden])").first().waitFor();
  if (process.env.EXPECT_OFFLINE) {
    assert(await page.isVisible(".manual"));
    assert.equal(await page.inputValue("[name=age]"), "8");
    await page.click(".manual");
    assert(await page.isVisible(".application-dialog"));
    console.log("offline fallback OK");
    return;
  }
  assert.equal(await page.isVisible(".success"), true, await page.innerText("#form-status"));
  assert.match(await page.innerText(".success h3"), /Тестовая заявка/);
  assert.match(await page.innerText(".receipt"), /ZM-/);
  assert.equal(requests.length, 1);
  assert.equal(await page.inputValue("[name=name]"), "");
  await page.keyboard.press("Escape");
  console.log("browser submission OK");
  assert.deepEqual(errors, []);
  if (process.env.TEST_API) return;
  await fill(page);
  await page.check("[name=consent]");
  let attempt = 0;
  await page.route("**/api/applications", async route => {
    attempt++;
    if (attempt === 1) {
      await new Promise(resolve => setTimeout(resolve, 15400));
      return route.abort().catch(() => {});
    }
    const status = [0,0,429,503,200][attempt];
    await route.fulfill({status, json:{ok:false}});
  });
  await button.click();
  await page.locator(".manual").waitFor();
  assert.equal(await page.inputValue("[name=phone]"), "8 (000) 000-00-00");
  await button.click();
  await page.getByText(/Слишком много попыток/).waitFor();
  assert.equal(requests[1],requests[2]);
  await page.fill("[name=message]", "Второй тест");
  await button.click();
  await page.getByText(/Не получили подтверждение/).waitFor();
  assert.notEqual(requests[2],requests[3]);
  await button.click();
  await page.locator(".submit:enabled").waitFor();
  assert.equal(await page.isVisible(".success"), false);
  await page.click(".manual");
  assert.match(await page.inputValue(".application-text"), /Второй тест/);
  assert.deepEqual(errors, []);
  console.log("timeout, 429, 503, unconfirmed 200 and retry keys OK");
}
(async () => {
  const browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL || "msedge"});
  try { await run(browser); } finally { await browser.close(); }
})();
