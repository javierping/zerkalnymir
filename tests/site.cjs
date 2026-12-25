// Playwright. Start preview.py first. Only the local preview is written to.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const url = "http://127.0.0.1:8132/";
const errors = [];

async function exercise(browser) {
  for (const width of [320,360,390,768,1024,1440,1920]) {
    const mobile = width < 760;
    const context = await browser.newContext({
      viewport: {width, height: mobile ? 800 : 950}, reducedMotion: "reduce",
      isMobile: mobile, hasTouch: mobile, locale:"ru-RU"
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
    page.on("response", r => {
      if (r.url().startsWith(url) && r.status() >= 400) errors.push(r.url());
    });
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "width " + width);
    assert.equal(await page.locator("iframe").count(), 0);
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
    assert(await page.evaluate(() => [...document.querySelectorAll('a[href^="#"]')].every(a => document.querySelector(a.hash))));
    assert(await page.evaluate(() => ["tel:", "https://max.ru/", "https://yandex.ru/maps/", "tg://", "https://rutube.ru/video/"]
      .every(prefix => [...document.links].some(a => a.href.startsWith(prefix)))));
    if (width <= 1050) {
      await page.click(".menu-btn");
      await page.keyboard.press("Escape");
      assert(!await page.isVisible(".nav"));
      await page.click(".menu-btn");
    }
    await page.locator("nav summary").first().click();
    await page.click('.nav [href="#director"]');
    assert(page.url().endsWith("#director"));
    assert(await page.evaluate(() => document.querySelector("#director").getBoundingClientRect().top >= document.querySelector("header").offsetHeight));
    if (width === 390 || width === 1440) {
      await page.locator(".brand").first().click();
      await page.click(".next");
      await page.locator(".scene-name").getByText(/Глиняных/).waitFor();
      await page.click(".prev");
      await page.getByText("«Неотступно»", {exact:true}).first().waitFor();
      await page.click(".watch");
      await page.route("https://rutube.ru/**", r => r.fulfill({contentType:"text/html", body:"<p>Test player</p>"}));
      await page.click(".play");
      assert.equal(await page.locator("iframe[allowfullscreen]").count(), 1);
      await page.click(".stop");
      assert.equal(await page.locator("iframe").count(), 0);
      await page.click(".play");
      await page.evaluate(() => document.querySelector("#archive").scrollIntoView());
      await page.waitForFunction(() => !document.querySelector(".video-frame iframe"));
      const cards = page.locator(".album-card");
      await cards.first().waitFor();
      assert.equal(await cards.count(), 8);
      await cards.first().click();
      assert.equal(await page.locator(".album-photo").count(), 21);
      await page.locator(".album-photo").first().click();
      await page.waitForFunction(() => document.querySelector(".lightbox-media img").naturalWidth > 0);
      await page.keyboard.press("ArrowRight");
      assert.equal(await page.textContent(".lightbox-count"), "2 / 21");
      await page.keyboard.press("ArrowLeft");
      if (mobile) {
        const cdp = await context.newCDPSession(page);
        for (const [type,x] of [["touchStart",305],["touchMove",130],["touchEnd",0]]) {
          await cdp.send("Input.dispatchTouchEvent", {type,touchPoints:x ? [{x,y:350}] : []});
        }
        assert.equal(await page.textContent(".lightbox-count"), "2 / 21");
      }
      await page.keyboard.press("Escape");
      assert(await page.evaluate(() => document.activeElement.matches(".album-photo")));
      await page.keyboard.press("Escape");
      assert(await page.evaluate(() => document.activeElement.matches(".album-card")));
      for (let i=1;i<8;i++) {
        await cards.nth(i).click();
        assert.equal(await page.locator(".album-photo").count(), await page.evaluate(n => window.PHOTO_ALBUMS[n].photos.length, i));
        await page.keyboard.press("Escape");
      }
      await page.locator(".work").first().click();
      await page.waitForSelector(".lightbox[open]");
      await page.keyboard.press("Escape");
      await page.click(".faq summary");
      assert(await page.isVisible(".faq details[open] p"));
      await page.click(".nav-cta");
      await page.locator(".manual-mode:visible").click({timeout:500}).catch(() => {});
      await page.fill("[name=name]","Тестовый родитель");
      await page.fill("[name=age]","8");
      await page.fill("[name=phone]","8 000 000-00-00");
      await page.click(".submit");
      assert(await page.isVisible(".application-dialog"));
      assert.match(await page.inputValue(".application-text"), /\+70000000000/);
      assert.equal(await page.locator(".application-dialog a").count(), 3);
      await page.keyboard.press("Escape");
      assert.equal(await page.inputValue("[name=age]"), "8");
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.evaluate(() => {document.documentElement.style.fontSize = "125%";});
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "125% font");
    }
    await context.close();
    console.log("OK", width);
  }
  const nojs = await browser.newPage({javaScriptEnabled:false, viewport:{width:360,height:720}});
  await nojs.goto(url);
  assert(await nojs.isVisible(".studio-phone") && await nojs.isVisible(".studio-address"));
  assert(!await nojs.isVisible("form"));
  assert.deepEqual(errors, []);
  console.log("No JS, internal links and console OK");
}

(async () => {
  const b = await chromium.launch({channel: process.env.BROWSER_CHANNEL || "msedge"});
  try { await exercise(b); } finally { await b.close(); }
})();
