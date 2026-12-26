"use strict";

const $ = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const light = navigator.connection?.saveData || navigator.deviceMemory <= 2 || navigator.hardwareConcurrency <= 2;
document.documentElement.classList.toggle("quiet", light);
const motion = () => !reduced.matches && !light && !document.hidden && !!Element.prototype.animate;
function settleMotion() {
  if (motion()) return;
  for (const effect of document.getAnimations?.() || []) {
    if (Number.isFinite(effect.effect?.getComputedTiming().endTime)) effect.finish();
  }
}
reduced.addEventListener("change", settleMotion);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) settleMotion();
  else onScroll();
});

// Preserve native links, history, focus restoration and scrolling.
const header = $(".header"), burger = $(".menu-btn"), drawer = $(".drawer");
const links = all(".drawer nav a");
const compact = all(".nav a");
burger.hidden = false;
burger.onclick = () => {
  drawer.showModal();
  drawer.scrollTop = 0;
  burger.setAttribute("aria-expanded", "true");
};
drawer.addEventListener("close", () => burger.setAttribute("aria-expanded", "false"));
drawer.addEventListener("click", event => {
  const link = event.target.closest("a");
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  // Close in the same event, then let the browser navigate normally.
  drawer.close();
});
let ticking = false, activeSection;
const sections = links.map(a => $(a.hash));
const owners = {director:"about", team:"about", video:"archive", reviews:"visit", faq:"visit"};
function updateNav() {
  const edge = header.offsetHeight + 64;
  let section = "";
  for (const element of sections) {
    if (element.getBoundingClientRect().top <= edge) section = element.id;
  }
  header.classList.toggle("scrolled", scrollY > 24);
  ticking = false;
  if (activeSection === section) return;
  activeSection = section;
  for (const group of [links, compact]) {
    const active = "#" + (group === compact ? owners[section] || section : section);
    for (const link of group) {
      if (link.hash === active) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    }
  }
}
function onScroll() {
  if (!ticking && !document.hidden) {
    ticking = true;
    requestAnimationFrame(updateNav);
  }
}
addEventListener("scroll", onScroll, {passive: true});
addEventListener("resize", onScroll);
if (window.ResizeObserver) new ResizeObserver(onScroll).observe(document.body);
updateNav();

// Observe groups below the fold. A late observation must never dim visible text.
if (motion() && window.IntersectionObserver) {
  const entrances = new IntersectionObserver(entries => {
    for (const {target, isIntersecting, boundingClientRect} of entries) {
      if (!isIntersecting) continue;
      entrances.unobserve(target);
      if (motion() && boundingClientRect.top >= innerHeight) {
        target.animate([{opacity:0, translate:"0 9px"}, {opacity:1, translate:"none"}],
          {duration:300, easing:"cubic-bezier(.2,.72,.24,1)"});
      }
    }
  }, {rootMargin:"0px 0px 60px"});
  const groups = ".section-head, .intro-copy, .class-photo, .director-copy, .director-photo, .person, .work, .album-card, .visit-facts, .reviews-grid, .faq, .contact-intro, .contact-details, .video-player";
  all(groups).filter(el => !el.closest("details") && el.getBoundingClientRect().top > innerHeight)
    .forEach(el => entrances.observe(el));
}

// Native close releases focus and modality immediately. CSS handles the short
// visual exit separately, so a second Escape always reaches the parent dialog.
all("dialog").forEach(dialog => {
  $(".modal-close", dialog).onclick = () => dialog.close();
  dialog.addEventListener("click", event => {
    if (event.target !== dialog || !dialog.open) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
});

// Keep a small number of nearby frames in the browser's image cache.
const speculate = !light && !/2g/.test(navigator.connection?.effectiveType || "");
const nearby = new Map();
function warm(item) {
  if (!speculate || document.hidden || nearby.has(item.src)) return;
  const image = new Image();
  image.fetchPriority = "low";
  image.onerror = () => nearby.delete(item.src);
  image.src = item.src;
  nearby.set(item.src, image);
  if (nearby.size > 6) nearby.delete(nearby.keys().next().value);
}

// Each viewer has one pending request. Never publish metadata for an image
// until its pixels are ready. Keep the opaque base until the fade completes.
function viewer(surface, status, retry, commit) {
  let items = [], current = -1, pending = -1, failed = -1, generation = 0;
  let fade, hint, preload;
  function setStatus(message = "", error = false) {
    clearTimeout(hint);
    status.textContent = message;
    retry.hidden = !error;
    if (surface === stage) enlarge.setAttribute("aria-disabled", String(pending >= 0));
    surface.setAttribute("aria-busy", String(pending >= 0));
  }
  function display(image) {
    fade?.finish();
    all(".frame.retiring", surface).forEach(el => el.remove());
    const previous = $(".frame", surface);
    const layer = document.createElement("div");
    layer.className = "frame";
    layer.append(image);
    surface.append(layer);
    if (!motion() || !previous?.firstElementChild.naturalWidth) {
      previous?.remove();
      return;
    }
    previous.classList.add("retiring");
    previous.setAttribute("aria-hidden", "true");
    previous.firstElementChild.className = "retiring";
    fade = layer.animate([{opacity:0}, {opacity:1}], {duration:240, easing:"ease-out"});
    fade.onfinish = fade.oncancel = () => previous.remove();
  }
  async function load(index, preview) {
    if (!items.length) return;
    const id = ++generation;
    clearTimeout(preload);
    index = (index + items.length) % items.length;
    failed = -1;
    pending = index === current ? -1 : index;
    setStatus();
    if (pending < 0) return;
    const item = items[index];
    const image = nearby.get(item.src) || new Image();
    nearby.delete(item.src);
    // On opening, the already visible thumbnail has the same composition as
    // the original. Both layers use contain in the same fixed-size viewport.
    if (preview?.naturalWidth && !image.naturalWidth) {
      const small = new Image();
      small.src = preview.currentSrc;
      small.alt = item.alt;
      small.className = "preview";
      display(small);
      commit(item, index, items.length);
    } else {
      hint = setTimeout(() => setStatus("Открываем фото…"), 200);
    }
    image.fetchPriority = "high";
    image.draggable = false;
    image.alt = item.alt;
    image.dataset.scene = index;
    try {
      if (image.decode) {
        if (!image.src) image.src = item.src;
        await image.decode();
      } else {
        await new Promise((resolve, reject) => {
          image.onload = resolve;
          image.onerror = reject;
          image.src = item.src;
        });
      }
    } catch {
      if (id !== generation) return;
      failed = index;
      pending = -1;
      setStatus("Фото недоступно", true);
      return;
    }
    if (id !== generation) return;
    current = index;
    pending = -1;
    display(image);
    commit(item, index, items.length);
    setStatus();
    if (surface === media && speculate) {
      preload = setTimeout(() => {
        if (!box.open || id !== generation) return;
        warm(items[(current + 1) % items.length]);
        warm(items[(current + items.length - 1) % items.length]);
      }, 65);
    }
  }
  retry.onclick = () => load(failed);
  return {
    load,
    step: delta => load((pending >= 0 ? pending : current >= 0 ? current : failed) + delta),
    get current() { return current; },
    stop() { generation++; pending = -1; clearTimeout(hint); clearTimeout(preload); },
    get busy() { return pending >= 0; },
    reset(list = [], index = -1) {
      generation++;
      items = list;
      current = index;
      pending = failed = -1;
      setStatus();
      if (index >= 0) commit(list[index], index, list.length);
      else {
        fade?.cancel();
        all(".frame", surface).forEach(el => el.remove());
      }
    }
  };
}

const works = all(".work");
const performances = works.map(button => ({
  src: button.dataset.src, alt: $("img", button).alt, title: $("b", button).textContent
}));
const slider = $(".slider"), scrub = $(".position input"), stage = $(".scenery");
const scenes = [
  {src: $("img", stage).getAttribute("src"), title: $(".scene-name").textContent, alt: $("img", stage).alt},
  performances[4],
  {src: "gallery/full/тайна глваной игрушки/Зеркальный Мир '24-126.webp", title: "«Тайна главной игрушки» · дуэт", alt: "Танцовщицы в белом и синем костюмах исполняют поддержку в лиловом свете"},
  {src: "gallery/full/тайна глваной игрушки/Зеркальный Мир '24-288.webp", title: "«Тайна главной игрушки» · соло", alt: "Танцовщица в зелёном костюме в глубоком прогибе"}
];
const enlarge = $(".enlarge");
const hero = viewer(stage, $(".scene-status"), $(".scene-retry"), (item, index, count) => {
  $(".scene-name").textContent = item.title;
  scrub.value = index + 1;
  scrub.setAttribute("aria-valuetext", (index + 1) + " из " + count + ", " + item.title);
  $(".position i").style.setProperty("--offset", index * 100 + "%");
});
hero.reset(scenes, 0);
const firstScene = $("img", stage);
function warmScenes() {
  if (stage.getBoundingClientRect().bottom > 0) {
    for (const index of [1,3,2]) warm(scenes[index]);
  }
}
if (speculate) {
  if (firstScene.complete) warmScenes();
  else firstScene.addEventListener("load", warmScenes, {once:true});
}
all(".slides [hidden]", slider).forEach(item => item.hidden = false);
$(".prev").onclick = () => hero.step(-1);
$(".next").onclick = () => hero.step(1);
enlarge.onclick = () => { if (!hero.busy) view(scenes, hero.current); };
scrub.oninput = () => {
  const index = Number(scrub.value) - 1;
  scrub.value = hero.current + 1;
  hero.load(index);
};
function arrowKeys(element, control) {
  element.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      control.step(event.key === "ArrowRight" ? 1 : -1);
    }
  });
}
arrowKeys(slider, hero);

const box = $(".lightbox"), media = $(".lightbox-media"), album = $(".album-dialog");
const full = viewer(media, $("p", media), $(".retry"), (item, index, count) => {
  $(".lightbox-title").textContent = item.title;
  $(".lightbox-count").textContent = (index + 1) + " / " + count;
});
function view(list, i, preview) {
  if (box.open) return;
  full.reset(list);
  $(".lightbox-title").textContent = $(".lightbox-count").textContent = "";
  box.showModal();
  full.load(i, preview);
}
box.onclose = () => {
  if (box.open) return;
  // Leave the last frame in place during the native exit transition.
  full.stop();
  afterExit(box, () => full.reset());
};
$(".lightbox-prev").onclick = () => full.step(-1);
$(".lightbox-next").onclick = () => full.step(1);
arrowKeys(box, full);

function swipe(surface, move) {
  let start;
  surface.addEventListener("pointerdown", e => {
    start = null;
    if (!e.isPrimary || e.button !== 0 || e.target.closest("button,a,input")) return;
    start = {id:e.pointerId, x:e.clientX, y:e.clientY};
  });
  surface.addEventListener("pointermove", e => {
    if (!start || e.pointerId !== start.id || start.captured) return;
    const dx = Math.abs(start.x - e.clientX), dy = Math.abs(start.y - e.clientY);
    if (Math.max(dx,dy) < 10) return;
    if (dx <= dy * 1.4) { start = null; return; }
    surface.setPointerCapture(e.pointerId);
    start.captured = true;
  });
  for (const event of ["pointercancel","lostpointercapture","pointerleave"]) {
    surface.addEventListener(event, () => { start = null; });
  }
  surface.addEventListener("pointerup", e => {
    if (!start || e.pointerId !== start.id) return;
    const dx = start.x - e.clientX, dy = start.y - e.clientY;
    if (Math.abs(dx) > Math.max(40, Math.abs(dy) * 1.4)) move(Math.sign(dx));
    start = null;
  });
}
swipe(media, full.step);
swipe(stage, hero.step);
works.forEach((button, i) => button.onclick = () => view(performances, i, $("img", button)));

function afterExit(dialog, cleanup) {
  const effects = dialog.getAnimations?.() || [];
  Promise.allSettled(effects.map(a => a.finished)).then(() => {
    if (!dialog.open) cleanup();
  });
}

const cards = all(".album-card"), photos = $(".album-photos");
const albumStatus = $(".album-status"), albumRetry = $(".album-retry");
let archiveRequest, albumVersion = 0;
function loadAlbums() {
  if (archiveRequest) return archiveRequest;
  archiveRequest = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "albums.generated.js";
    script.onerror = reject;
    script.onload = () => {
      const data = window.PHOTO_ALBUMS;
      if (!Array.isArray(data) || data.length !== cards.length ||
          !data.every((item, index) => item?.title === $("b", cards[index]).textContent &&
            Array.isArray(item.photos) && item.photos.length > (index ? 0 : 2) &&
            item.photos.every(pic => typeof pic?.src === "string" && pic.src.startsWith("gallery/full/") &&
              typeof pic.thumb === "string" && pic.thumb.startsWith("gallery/thumb/") &&
              typeof pic.srcset === "string" && pic.srcset.length && pic.width > 0 && pic.height > 0))) {
        reject(new Error("Неверные данные фотоархива"));
      } else resolve(data);
    };
    document.head.append(script);
  }).catch(error => {
    document.querySelector('script[src="albums.generated.js"]')?.remove();
    archiveRequest = undefined;
    throw error;
  });
  return archiveRequest;
}
// Fetch the small manifest as the archive approaches. A failed speculative
// request is retried by the regular open path with its own error UI.
if (speculate && window.IntersectionObserver) {
  const near = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    near.disconnect();
    loadAlbums().catch(() => {});
  }, {rootMargin:"850px"});
  near.observe($(".archive"));
}
// Native lazy loading may queue the entire album inside a scrolling dialog.
// Load the first rows immediately, then keep one more row ahead of the user.
function requestThumb(img) {
  img.srcset = img.dataset.srcset;
  img.src = img.dataset.src;
}
const nearThumb = window.IntersectionObserver && new IntersectionObserver(entries => {
  for (const {target, isIntersecting} of entries) {
    if (!isIntersecting || !target.isConnected) continue;
    nearThumb.unobserve(target);
    requestThumb(target);
  }
}, {root:album, rootMargin:"160px 0px"});
function thumb(item, i, items) {
  const button = document.createElement("button"), img = new Image();
  button.className = item.height > item.width ? "album-photo portrait" : "album-photo";
  button.setAttribute("aria-label", "Открыть фото " + (i + 1) + " из " + items.length);
  button.setAttribute("aria-haspopup", "dialog");
  img.width = item.width;
  img.height = item.height;
  img.decoding = "async";
  img.alt = item.alt;
  img.onload = () => button.classList.add("ready");
  img.onerror = () => button.classList.add("unavailable");
  img.sizes = "(max-width: 760px) 46vw, (max-width: 1050px) 29vw, min(22vw, 285px)";
  img.dataset.srcset = item.srcset;
  img.dataset.src = item.thumb;
  if (i < 6 || !nearThumb) requestThumb(img);
  else nearThumb.observe(img);
  button.append(img);
  button.onclick = () => view(items, i, img);
  return button;
}
async function openAlbum(index) {
  const id = ++albumVersion;
  albumRetry.hidden = true;
  albumStatus.textContent = "Открываем альбом…";
  $(".album-title").textContent = $("b", cards[index]).textContent;
  nearThumb?.disconnect();
  photos.replaceChildren();
  if (!album.open) album.showModal();
  else $(".album-close").focus({preventScroll:true});
  album.scrollTop = 0;
  try {
    const data = await loadAlbums();
    if (!album.open || id !== albumVersion) return;
    const {title, photos:list} = data[index];
    const items = list.slice(index === 0 ? 2 : 0).map((photo, i) => ({
      ...photo, title, alt: title + ", фотография " + (i + 1)
    }));
    albumStatus.textContent = "";
    photos.replaceChildren(...items.map(thumb));
  } catch {
    if (!album.open || id !== albumVersion) return;
    albumStatus.textContent = "Не удалось открыть альбом";
    albumRetry.hidden = false;
    albumRetry.onclick = () => openAlbum(index);
  }
}
cards.forEach((card, index) => {
  card.onclick = () => openAlbum(index);
  const prime = () => { if (speculate) loadAlbums().catch(() => {}); };
  card.addEventListener("pointerenter", prime, {once:true});
  card.addEventListener("focus", prime, {once:true});
});
album.onclose = () => {
  if (album.open) return;
  albumVersion++;
  nearThumb?.disconnect();
  afterExit(album, () => photos.replaceChildren());
};
if (window.ResizeObserver) {
  new ResizeObserver(([entry]) => {
    album.style.setProperty("--head-height", entry.target.offsetHeight + "px");
  }).observe($(".album-head"));
}

const frame = $(".video-frame"), play = $(".play"), stop = $(".stop");
const playerStatus = $(".player-status");
play.hidden = false;
function stopVideo() {
  $("iframe", frame)?.remove();
  stop.hidden = true;
  play.hidden = false;
  playerStatus.textContent = "";
}
play.onclick = () => {
  const iframe = document.createElement("iframe");
  iframe.title = "Видео театра танца «Зеркальный мир»";
  iframe.allowFullscreen = true;
  iframe.onerror = () => {
    if (iframe.isConnected) playerStatus.textContent = "Плеер недоступен. Откройте видео на Rutube.";
  };
  iframe.src = frame.dataset.player;
  play.hidden = true;
  stop.hidden = false;
  frame.append(iframe);
  if (motion()) iframe.animate([{opacity:0}, {opacity:1}], {duration:230});
  iframe.focus({preventScroll:true});
};
stop.onclick = () => {
  stopVideo();
  play.focus({preventScroll:true});
};
addEventListener("pagehide", stopVideo);

// Measure a flow-root so margins, padding and multi-row reviews all reverse
// on exactly the same timeline. Native details remain usable without JS.
for (const details of all("details")) {
  const summary = $("summary", details);
  const panel = document.createElement("div");
  panel.className = "fold";
  while (summary.nextSibling) panel.append(summary.nextSibling);
  details.append(panel);
  let timeline;
  const finish = () => {
    details.open = details.dataset.fold === "open";
    delete details.dataset.fold;
    timeline?.cancel();
    timeline = null;
  };
  summary.addEventListener("click", event => {
    if (!timeline && !motion()) return;
    event.preventDefault();
    const open = timeline ? details.dataset.fold !== "open" : !details.open;
    details.dataset.fold = open ? "open" : "closed";
    if (timeline) {
      if (!motion()) finish();
      else timeline.reverse();
      return;
    }
    details.open = true;
    const height = panel.getBoundingClientRect().height;
    timeline = panel.animate([
      {height:"0px", opacity:0},
      {height:height + "px", opacity:1}
    ], {duration:Math.min(340, 210 + height / 7), easing:"cubic-bezier(.36,0,.26,1)", fill:"both"});
    if (!open) timeline.reverse();
    timeline.onfinish = finish;
  });
  addEventListener("resize", () => { if (timeline) finish(); });
}
