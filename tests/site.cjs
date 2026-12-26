// Playwright. Start preview.py first. Only the local preview is written to.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const url = "http://127.0.0.1:8132/";
const errors = [];

async function localOnly(page) {
  await page.route("**/*", route => {
    const request = route.request();
    if (request.url().startsWith(url) && request.method() === "GET") return route.continue();
    if (request.method() !== "GET") errors.push("Blocked " + request.method());
    return route.fulfill({contentType:"text/html", body:"<p>Local fixture</p>"});
  });
}

async function committed(page, index, total) {
  await page.waitForFunction(({index, total}) => {
    const image = document.querySelector(".lightbox-media img:not(.retiring)");
    const count = document.querySelector(".lightbox-count").textContent;
    return image?.complete && image.naturalWidth > 0 && !image.hidden &&
      count === index + " / " + total && document.querySelector(".lightbox-title").textContent.trim().length > 0;
  }, {index, total});
}

async function exercise(browser) {
  for (const width of [320,360,390,430,768,844,1024,1440,1920]) {
    const mobile = width < 760;
    const context = await browser.newContext({
      viewport: {width, height: width === 844 ? 390 : mobile ? 800 : 950}, reducedMotion: "reduce",
      isMobile: mobile, hasTouch: mobile, locale:"ru-RU"
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
    page.on("response", r => {
      if (r.url().startsWith(url) && r.status() >= 400) errors.push(r.url());
    });
    await localOnly(page);
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "width " + width);
    assert.equal(await page.locator(".video-frame iframe").count(), 0);
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
    assert(await page.evaluate(() => [...document.querySelectorAll('a[href^="#"]')].every(a => document.querySelector(a.hash))));
    assert(await page.evaluate(() => ["tel:", "https://max.ru/", "https://yandex.ru/maps/", "https://t.me/", "https://rutube.ru/video/"]
      .every(prefix => [...document.links].some(a => a.href.startsWith(prefix)))));
    await page.click(".menu-btn");
    assert(await page.isVisible(".drawer"));
    await page.keyboard.press("Escape");
    assert(await page.evaluate(() => document.activeElement.matches(".menu-btn")));
    await page.click(".menu-btn");
    await page.click('.drawer [href="#director"]');
    assert(!await page.isVisible(".drawer"));
    assert(page.url().endsWith("#director"));
    assert(await page.evaluate(() => document.querySelector("#director").getBoundingClientRect().top >= document.querySelector("header").offsetHeight));
    if (width === 390 || width === 1440) {
      await page.locator(".brand").first().click();
      for (let title of ["Неотступно", "Дневник важных дат", "Тайна главной игрушки", "Сказ о солнце"]) {
        await page.click(".next");
        await page.locator(".scene-name").getByText(title).waitFor();
      }
      await page.focus(".position input");
      await page.keyboard.press("ArrowRight");
      await page.locator(".scene-name").getByText("Неотступно").waitFor();
      await page.click(".prev");
      await page.locator(".scene-name").getByText("Сказ о солнце").waitFor();
      await page.click(".enlarge");
      await committed(page, 1, 4);
      await page.keyboard.press("Escape");
      assert(await page.evaluate(() => document.activeElement.matches(".enlarge")));
      if (mobile) {
        const cdp = await context.newCDPSession(page);
        for (const [type,x] of [["touchStart",305],["touchMove",130],["touchEnd",0]]) {
          await cdp.send("Input.dispatchTouchEvent", {type,touchPoints:x ? [{x,y:200}] : []});
        }
        await page.locator(".scene-name").getByText("Неотступно").waitFor();
      }
      await page.click(".menu-btn");
      await page.click('.drawer [href="#video"]');
      await page.click(".play");
      assert.equal(await page.locator("iframe[allowfullscreen]").count(), 1);
      await page.click(".stop");
      assert.equal(await page.locator(".video-frame iframe").count(), 0);
      await page.click(".play");
      await page.evaluate(() => {
        document.querySelector("#archive").scrollIntoView();
        return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      });
      assert.equal(await page.locator(".video-frame iframe").count(), 1);
      await page.click(".stop");
      await page.waitForSelector(".video-frame iframe", {state:"detached"});
      const cards = page.locator(".album-card");
      await cards.first().waitFor();
      assert.equal(await cards.count(), 8);
      await cards.first().click();
      await page.waitForSelector(".album-dialog[open] .album-photo");
      assert.equal(await page.locator(".album-photo").count(), 21);
      await page.locator(".album-photo").first().click();
      await committed(page, 1, 21);
      await page.keyboard.press("ArrowRight");
      await committed(page, 2, 21);
      await page.keyboard.press("ArrowLeft");
      await committed(page, 1, 21);
      if (mobile) {
        const cdp = await context.newCDPSession(page);
        for (const [type,x] of [["touchStart",305],["touchMove",130],["touchEnd",0]]) {
          await cdp.send("Input.dispatchTouchEvent", {type,touchPoints:x ? [{x,y:350}] : []});
        }
        await committed(page, 2, 21);
      }
      await page.keyboard.press("Escape");
      assert(await page.evaluate(() => document.activeElement.matches(".album-photo")));
      await page.keyboard.press("Escape");
      assert(await page.evaluate(() => document.activeElement.matches(".album-card")));
      for (let i=1;i<8;i++) {
        await cards.nth(i).click();
        await page.waitForSelector(".album-dialog[open] .album-photo");
        assert.equal(await page.locator(".album-photo").count(), await page.evaluate(n => window.PHOTO_ALBUMS[n].photos.length, i));
        await page.keyboard.press("Escape");
      }
      await page.locator(".work").first().click();
      await committed(page, 1, await page.locator(".work").count());
      await page.keyboard.press("Escape");
      await page.click(".faq summary");
      assert(await page.isVisible(".faq details[open] p"));
      await page.click(".bar .brand");
      await page.click(".hero-actions .button");
      assert(await page.isVisible(".cloud iframe"));
      await page.locator(".manual-mode").scrollIntoViewIfNeeded();
      await page.click(".manual-mode");
      await page.click(".submit");
      assert(await page.evaluate(() => document.activeElement.matches("[name=name]")));
      assert(await page.isVisible("#error-name"));
      assert.equal(await page.textContent("#error-name"), "Введите ваше имя.");
      await page.fill("[name=name]","Тестовый родитель");
      await page.fill("[name=age]","8");
      for (const bad of ["123456789", "80000000000", "+10000000000", "123ABC4567", "+712345678901"]) {
        await page.fill("[name=phone]",bad);
        await page.click(".submit");
        assert(await page.isVisible("#error-phone"));
        assert(!await page.isVisible(".application-dialog"));
      }
      await page.fill("[name=phone]","+7 (000) 000-00-00");
      assert.equal(await page.inputValue("[name=phone]"), "0000000000");
      await page.click(".submit");
      assert(await page.isVisible(".application-dialog"));
      assert.match(await page.inputValue(".application-text"), /\+70000000000/);
      assert.equal(await page.locator(".application-dialog a").count(), 2);
      await page.keyboard.press("Escape");
      assert.equal(await page.inputValue("[name=age]"), "8");
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.evaluate(() => {document.documentElement.style.fontSize = "125%";});
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "125% font");
    }
    await context.close();
    console.log("OK", width);
  }
  const motion = await browser.newPage({viewport:{width:1280,height:840},reducedMotion:"no-preference"});
  await localOnly(motion);
  await motion.goto(url);
  const railTheme = () => motion.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--thumb").trim());
  const stageThumb = await railTheme();
  await motion.click(".menu-btn");
  await motion.click(".drawer .modal-close");
  await motion.waitForSelector(".drawer", {state:"hidden", timeout:1500});
  assert(await motion.evaluate(() => document.activeElement.matches(".menu-btn")));
  await motion.click(".menu-btn");
  await motion.click('.drawer a[href="#projects"]');
  await motion.waitForURL("**/#projects");
  await motion.locator(".work").first().click();
  const works = await motion.locator(".work").count();
  await committed(motion, 1, works);
  await motion.keyboard.press("ArrowRight");
  await committed(motion, 2, works);
  await motion.keyboard.press("ArrowLeft");
  await committed(motion, 1, works);
  await motion.keyboard.press("Escape");
  await motion.waitForSelector(".lightbox", {state:"hidden", timeout:1500});
  assert(await motion.evaluate(() => document.activeElement.matches(".work")));
  await motion.evaluate(() => {
    window.scrollTo({top:0,behavior:"instant"});
    for (let i=0;i<10;i++) document.querySelector(".next").click();
  });
  await motion.waitForFunction(() => document.querySelector(".scene-name").textContent.includes("Дневник")
    && document.querySelectorAll(".scenery img").length === 1);
  // Use native scrollbars to catch lateral movement when locking the page.
  await motion.evaluate(() => document.querySelector("#archive").scrollIntoView({behavior: "instant"}));
  await motion.waitForSelector(".album-card");
  await motion.waitForFunction(() => document.querySelector('.drawer [aria-current]')?.hash === "#archive");
  const positions = () => motion.evaluate(() => [
    document.querySelector(".menu-btn").getBoundingClientRect().x,
    document.querySelector(".album-card:nth-child(4)").getBoundingClientRect().x,
    window.scrollY,
  ]);
  const initial = await positions();
  assert.equal(await railTheme(), stageThumb);
  assert(await motion.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return style.getPropertyValue("--rail").trim() === style.getPropertyValue("--stage").trim();
  }));
  await motion.locator(".album-card").first().click();
  await motion.waitForSelector(".album-dialog[open] .album-photo");
  assert.equal(await motion.locator(".album-dialog").evaluate(el => getComputedStyle(el).getPropertyValue("--thumb").trim()), stageThumb);
  assert.deepEqual(await positions(), initial);
  const last = motion.locator(".album-photo").last();
  await last.scrollIntoViewIfNeeded();
  await motion.waitForFunction(() => document.querySelector(".album-dialog").scrollTop > 0);
  assert(await motion.evaluate(() => {
    const r = document.querySelector(".album-close").getBoundingClientRect();
    return document.elementFromPoint(r.x + 15, r.y + 15)?.matches(".album-close");
  }));
  const offset = () => motion.locator(".album-dialog").evaluate(el => el.scrollTop);
  const scroll = await offset();
  await last.click();
  assert.deepEqual(await positions(), initial);
  await committed(motion, 21, 21);
  await motion.keyboard.press("Escape");
  await motion.waitForSelector(".lightbox", {state:"hidden", timeout:1500});
  assert.equal(await offset(), scroll);
  await motion.click(".album-close");
  await motion.waitForSelector(".album-dialog", {state:"hidden", timeout:1500});
  assert.deepEqual(await positions(), initial);
  console.log("Album, thumbnail focus, scroll and header positions OK");
  await motion.close();
  console.log("Motion, rapid input and focus restoration OK");

  // An isolated form imitates the public Yandex embed resize protocol.
  for (const reducedMotion of ["reduce","no-preference"]) {
    const page = await browser.newPage({viewport:{width:390,height:820}, reducedMotion});
    await localOnly(page);
    await page.goto(url + "#contact", {waitUntil:"domcontentloaded"});
    const frame = page.locator(".cloud iframe");
    await frame.evaluate(el => el.scrollIntoView({behavior:"instant"}));
    const fixture = page.frameLocator(".cloud iframe").getByText("Local fixture");
    const resize = height => fixture.evaluate((el, value) =>
      parent.postMessage(JSON.stringify({"iframe-height":value}), "*"), height);
    const heightIs = height => page.waitForFunction(value =>
      document.querySelector(".cloud iframe").offsetHeight === value, height);
    await resize(825);
    await heightIs(825);
    await resize(-50);
    await page.evaluate(() => window.postMessage('{"iframe-height":92}', "*"));
    await frame.evaluate(el => {
      el.focus({preventScroll:true});
      window.scrollBy({top:460,behavior:"instant"});
    });
    assert.equal(await frame.evaluate(el => el.style.height), "825px");
    const gap = () => page.evaluate(() => document.querySelector(".manual-mode").getBoundingClientRect().top -
      document.querySelector(".cloud iframe").getBoundingClientRect().bottom);
    const before = await gap();
    await resize(155);
    await heightIs(155);
    assert.equal(await gap(), before);
    await page.waitForFunction(() => document.querySelector(".cloud iframe").getBoundingClientRect().top >=
      document.querySelector(".header").offsetHeight);
    await page.locator(".message-shortcut").click();
    await page.waitForSelector("#signup-form:not([hidden])");
    assert.equal(await page.getAttribute(".manual-mode","aria-expanded"), "true");
    await page.close();
  }
  console.log("Embedded form resizing, confirmation and messenger shortcut OK");

  const nojs = await browser.newPage({javaScriptEnabled:false, viewport:{width:360,height:720}});
  await localOnly(nojs);
  await nojs.goto(url);
  assert(await nojs.isVisible(".studio-phone") && await nojs.isVisible(".studio-address"));
  assert(!await nojs.isVisible("form"));
  assert.deepEqual(errors, []);
  console.log("No JS, internal links and console OK");
}

(async () => {
  const b = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    ignoreDefaultArgs: ["--hide-scrollbars"],
    args: ["--disable-features=OverlayScrollbar"],
  });
  try { await exercise(b); } finally { await b.close(); }
})();
