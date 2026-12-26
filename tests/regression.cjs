// Start the local preview, then node tests/regression.cjs [matrix|gallery|dialogs].
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = "http://127.0.0.1:8132/";
const widths = [320, 360, 390, 430, 768, 1024, 1363, 1440, 1920];
const modes = ["no-preference", "reduce"];

async function check(browser, width, reducedMotion, run) {
  const context = await browser.newContext({
    viewport: {width, height: width < 760 ? 800 : 936}, locale: "ru-RU",
    reducedMotion, isMobile: width < 760, hasTouch: width < 760, serviceWorkers: "block"
  });
  const page = await context.newPage();
  page.setDefaultTimeout(4500);
  const errors = [], expected = new Set();
  const fault = {match: () => false};
  await context.route("**/*", route => {
    const request = route.request(), url = request.url();
    if (!url.startsWith(base) || request.method() !== "GET") {
      if (request.method() !== "GET") errors.push("Blocked " + request.method());
      return route.fulfill({contentType:"text/html", body:"<p>Local fixture</p>"});
    }
    if (fault.match(request)) {
      expected.add(url);
      return route.fulfill({status:503, body:""});
    }
    return route.continue();
  });
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => {
    if (m.type() === "error" && !expected.has(m.location().url)) errors.push(m.text());
  });
  page.on("response", r => {
    if (r.status() >= 400 && !expected.has(r.url())) errors.push(r.status() + " " + r.url());
  });
  page.on("requestfailed", r => {
    if (r.failure()?.errorText !== "net::ERR_ABORTED") errors.push(r.failure()?.errorText + " " + r.url());
  });
  try {
    await run(page, fault);
    assert.deepEqual(errors, []);
    console.log("OK", run.name, width, reducedMotion);
  } catch (e) {
    console.error(run.name, width, reducedMotion, page.url(), errors, await page.evaluate(() => ({
      scrollY, top: location.hash && document.querySelector(location.hash)?.getBoundingClientRect().top,
      active:document.querySelector(".drawer nav [aria-current]")?.hash,
      dialogs:Array.from(document.querySelectorAll("dialog[open]"), d => d.className)
    })).catch(() => null));
    throw e;
  } finally { await context.close(); }
}

async function landed(page, hash) {
  await page.waitForURL(url => url.hash === hash);
  await page.evaluate(() => { window.stable = 0; });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(hash => {
    const el = document.querySelector(hash);
    const target = Math.max(parseFloat(getComputedStyle(el).scrollMarginTop),
      scrollY + el.getBoundingClientRect().top + innerHeight - document.documentElement.scrollHeight);
    const aligned = Math.abs(el.getBoundingClientRect().top - target) < 2;
    const active = document.querySelector(".drawer nav [aria-current]")?.hash === hash;
    window.stable = aligned && active ? (window.stable || 0) + 1 : 0;
    return window.stable >= 5;
  }, hash);
  const state = await page.evaluate(() => ({
    overflow:document.documentElement.scrollWidth - innerWidth, shifts: window.shifts,
    cards:document.querySelectorAll(".album-card").length, height:document.querySelector(".album-grid").offsetHeight
  }));
  assert(state.overflow <= 0, "Horizontal overflow " + JSON.stringify(state));
  assert.equal(state.cards, 8);
  assert(state.shifts < .1, "Unexpected layout shifts " + JSON.stringify(state));
  return state.height;
}

async function matrix(page) {
  await page.addInitScript(() => {
    window.shifts = 0;
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.shifts += entry.value;
    }).observe({type:"layout-shift", buffered:true});
  });
  await page.goto(base, {waitUntil:"domcontentloaded"});
  const initial = await page.evaluate(() => ({
    height:document.querySelector(".album-grid").offsetHeight,
    cards:document.querySelectorAll(".album-card").length
  }));
  assert.equal(initial.cards, 8, "Missing static album cards");
  const link = page.locator('.nav a[href="#contact"]');
  if (await link.isVisible()) await link.click();
  else {
    await page.press(".menu-btn", "Enter");
    await page.press('.drawer nav a[href="#contact"]', "Enter");
  }
  const finalHeight = await landed(page, "#contact");
  assert(Math.abs(finalHeight - initial.height) < 50, "Gallery height changed " + initial.height + " -> " + finalHeight);
  if ([390, 1363].includes(page.viewportSize().width)) {
    await page.press(".menu-btn", "Enter");
    await page.press('.drawer nav a[href="#visit"]', "Enter");
    await landed(page, "#visit");
    await page.goBack();
    await landed(page, "#contact");
    await page.goForward();
    await landed(page, "#visit");
  }
  // Distinct requests force full document navigation rather than same-page jumps.
  for (const hash of ["#contact", "#visit", "#video"]) {
    await page.goto(base + "?direct=" + hash.slice(1) + hash, {waitUntil:"domcontentloaded"});
    await landed(page, hash);
  }
}

const picture = async (page, index, box = false) => {
  await page.waitForFunction(({index,box}) => {
    const imgs = document.querySelectorAll(box ? ".lightbox-media img" : ".scenery img");
    const number = box ? parseInt(document.querySelector(".lightbox-count").textContent) :
      Number(document.querySelector(".position input").value);
    return number === index && imgs.length === 1 && imgs[0].naturalWidth && !imgs[0].hidden;
  }, {index, box});
  return page.evaluate(box => {
    const img = document.querySelector(box ? ".lightbox-media img" : ".scenery img");
    return {src:img.currentSrc, alt:img.alt, title:document.querySelector(box ? ".lightbox-title" : ".scene-name").textContent};
  }, box);
};

async function burst(page, selector, count, ms) {
  await page.evaluate(async ({selector,count,ms}) => {
    const button = document.querySelector(selector);
    for (let i=0; i<count; i++) {
      if (i) await new Promise(resolve => setTimeout(resolve, ms));
      button.click();
    }
  }, {selector,count,ms});
}

async function gallery(page, fault) {
  // Fail the background request as well as the first explicit navigation.
  fault.match = r => decodeURIComponent(r.url()).endsWith("/Неотступно.webp");
  const cdp = await page.context().newCDPSession(page);
  const metrics = {Layout:0, Paint:0, LayoutShift:0};
  cdp.on("Tracing.dataCollected", ({value}) => {
    for (const event of value) if (Object.hasOwn(metrics, event.name)) metrics[event.name]++;
  });
  await cdp.send("Tracing.start", {categories:"devtools.timeline,loading", transferMode:"ReportEvents"});
  await page.goto(base);
  await page.evaluate(() => {
    window.frameErrors = [];
    function inspect() {
      for (const selector of [".scenery img",".lightbox-media img"]) {
        if (document.querySelectorAll(selector).length > 2) window.frameErrors.push(selector);
      }
      requestAnimationFrame(inspect);
    }
    inspect();
  });
  const first = await picture(page, 1);
  const max = Number(await page.getAttribute(".position input", "max"));
  assert.equal(max, 4);
  const next = await page.locator(".work").filter({hasText:"Неотступно"}).evaluate(el =>
    new URL(el.dataset.src, document.baseURI).href);
  fault.match = r => r.url() === next;
  await page.click(".next");
  await page.waitForSelector(".scene-retry");
  assert.deepEqual(await picture(page, 1), first);
  fault.match = () => false;
  await page.click(".scene-retry");
  const second = await picture(page, 2);
  assert.notEqual(first.src, second.src);
  assert((await page.getAttribute(".position input", "aria-valuetext")).startsWith("2 "));
  await burst(page, ".next", 15, 40);
  assert.deepEqual(await picture(page, 1), first);
  await burst(page, ".prev", 7, 100);
  assert.deepEqual(await picture(page, 2), second);
  await page.click(".enlarge");
  assert.deepEqual(await picture(page, 2, true), second);
  await burst(page, ".lightbox-prev", 5, 250);
  assert.deepEqual(await picture(page, 1, true), first);
  await page.keyboard.press("Escape");
  await page.waitForSelector(".lightbox", {state:"hidden"});
  assert(await page.evaluate(() => document.activeElement.matches(".enlarge")));
  await page.press(".position input", "ArrowLeft");
  assert.deepEqual(await picture(page, 1), first);
  assert.deepEqual(await page.evaluate(() => window.frameErrors), []);
  const done = new Promise(resolve => cdp.once("Tracing.tracingComplete", resolve));
  await cdp.send("Tracing.end");
  await done;
  assert(metrics.Paint > 0);
  console.log("Trace events", metrics);
}

async function dialogs(page, fault) {
  fault.match = r => r.url().includes("albums.generated.js");
  await page.goto(base + "#archive");
  const card = page.locator(".album-card").first();
  await card.click();
  await page.waitForSelector(".album-dialog[open] .album-retry");
  fault.match = () => false;
  await page.click(".album-retry");
  await page.waitForSelector(".album-photo");
  // Fail photo 2 including its speculative fetch while leaving photo 1 intact.
  const second = await page.evaluate(() => new URL(window.PHOTO_ALBUMS[0].photos[3].src, document.baseURI).href);
  fault.match = r => r.url() === second;
  await page.locator(".album-photo").first().click();
  await page.waitForFunction(() => document.querySelector(".lightbox-media img")?.currentSrc.includes("/full/"));
  const first = await picture(page, 1, true);
  await page.keyboard.press("ArrowRight");
  await page.waitForSelector(".lightbox .retry");
  assert.deepEqual(await picture(page, 1, true), first);
  fault.match = () => false;
  await page.click(".lightbox .retry");
  assert.equal((await picture(page, 2, true)).src, second);
  const cdp = await page.context().newCDPSession(page);
  const frame = await page.locator(".lightbox-media").boundingBox();
  for (const [type,x] of [["touchStart",.7],["touchMove",.3],["touchEnd",0]]) {
    await cdp.send("Input.dispatchTouchEvent", {type, touchPoints:x ?
      [{x:frame.x + frame.width*x, y:frame.y + frame.height/2}] : []});
  }
  await picture(page, 3, true);
  // Two fingers on the photo must not be interpreted as a one-finger swipe.
  const points = distance => [-1,1].map((sign,i) => ({
    id:i+1, x:frame.x + frame.width/2 + sign * distance, y:frame.y + frame.height/2
  }));
  await cdp.send("Input.dispatchTouchEvent", {type:"touchStart", touchPoints:points(30)});
  for (const distance of [50,70,90]) {
    await cdp.send("Input.dispatchTouchEvent", {type:"touchMove", touchPoints:points(distance)});
  }
  await cdp.send("Input.dispatchTouchEvent", {type:"touchEnd", touchPoints:[]});
  await cdp.send("Emulation.resetPageScaleFactor");
  await picture(page, 3, true);
  await page.setViewportSize({width:844, height:390});
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.waitForSelector("dialog[open]", {state:"detached"});
  assert(await card.evaluate(el => el === document.activeElement));
  await card.click();
  await page.waitForSelector(".album-dialog[open] .album-photo");
  await page.keyboard.press("Escape");
  await page.waitForSelector("dialog[open]", {state:"detached"});
  await page.setViewportSize({width:390,height:800});
  for (const selector of [".visit .more", ".faq details"]) {
    await page.locator(selector).first().scrollIntoViewIfNeeded();
    await burst(page, selector + " summary", 7, 50);
    await page.waitForFunction(sel => {
      const el = document.querySelector(sel);
      return el.open && !el.getAnimations({subtree:true}).length && el.offsetHeight > el.querySelector("summary").offsetHeight;
    }, selector);
    await burst(page, selector + " summary", 5, 60);
    await page.waitForFunction(sel => {
      const el = document.querySelector(sel);
      return !el.open && !el.getAnimations({subtree:true}).length;
    }, selector);
  }
}

(async () => {
  const browser = await chromium.launch({channel:"msedge", ignoreDefaultArgs:["--hide-scrollbars"],
    args:["--disable-features=OverlayScrollbar","--disable-background-networking"]});
  try {
    const only = process.argv[2];
    assert(!only || ["matrix","gallery","dialogs"].includes(only));
    if (!only || only === "matrix") {
      const queue = widths.flatMap(w => modes.map(m => [w,m]));
      const worker = async () => { while (queue.length) await check(browser, ...queue.shift(), matrix); };
      await worker();
    }
    for (const run of [gallery,dialogs]) if (!only || only === run.name) {
      for (const mode of modes) await check(browser, run === dialogs ? 390 : 1363, mode, run);
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
