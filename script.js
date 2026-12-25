"use strict";

const $ = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const light = navigator.connection?.saveData || navigator.deviceMemory <= 2 || navigator.hardwareConcurrency <= 2;
document.documentElement.classList.toggle("quiet", light);
const motion = () => !reduced.matches && !light && !document.hidden && !!Element.prototype.animate;
reduced.addEventListener("change", () => {
  if (reduced.matches) document.getAnimations().forEach(animation => animation.cancel());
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
  if (!link || closing.has(drawer) || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (!link.hash || !motion()) return drawer.close();
  event.preventDefault();
  dismiss(drawer).then(() => {
    if (location.hash === link.hash) $(link.hash).scrollIntoView();
    else location.hash = link.hash;
  });
});
let ticking = false, activeSection;
const sections = links.map(a => $(a.hash));
const stageSections = all(".hero, .projects, .video, body > footer");
const root = document.documentElement;
const owners = {director:"about", team:"about", video:"archive", awards:"about", reviews:"visit", faq:"visit"};
function updateNav() {
  const edge = header.offsetHeight + 64;
  // Match the native thumb to the section alongside it, even after expanding a list.
  const progress = scrollY / Math.max(1, root.scrollHeight - innerHeight);
  const thumbY = Math.max(24, Math.min(innerHeight - 24, progress * innerHeight));
  const dark = stageSections.some(section => {
    const rect = section.getBoundingClientRect();
    return rect.top <= thumbY && rect.bottom > thumbY;
  });
  let section = "";
  for (const element of sections) {
    if (element.getBoundingClientRect().top <= edge) section = element.id;
  }
  root.classList.toggle("on-stage", dark);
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

let observer;
if (motion() && window.IntersectionObserver) {
  observer = new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      if (!motion()) continue;
      target.classList.add("enter");
      target.addEventListener("animationend", () => target.classList.remove("enter"), {once: true});
    }
  }, {rootMargin: "0px 0px 32px"});
  const entrances = [
    ".reveal", ".disciplines", ".award-list article", ".more > summary", ".visit > .button",
    ".faq h3", ".faq details", ".contact-copy > *:not(.contact-links)", ".contact-links a",
    ".manual-mode", ".cloud iframe", "body > footer > *", "body > footer div a"
  ];
  all(entrances.join(",")).forEach((el, i) => {
    if (el.matches(".work,.review,.person")) el.style.setProperty("--delay", (i % 3) * 55 + "ms");
    observer.observe(el);
  });
}

const works = all(".work");
const performances = works.map(button => ({
  src: button.dataset.src, alt: $("img", button).alt, title: $("b", button).textContent
}));
const slider = $(".slider"), scrub = $(".position input"), stage = $(".scenery");
const scenes = [
  {src: $("img", stage).getAttribute("src"), title: $(".scene-name").textContent, alt: $("img", stage).alt},
  performances[4],
  {src: "gallery/full/дневник важных дат/DSC_7032.webp", title: "«Дневник важных дат»", alt: "Прыжок в красном свете"},
  performances[0],
  {src: "gallery/full/тайна глваной игрушки/Зеркальный Мир '24-288.webp", title: "«Тайна главной игрушки»", alt: "Дуэт в зелёных костюмах"}
];
let sceneIndex = 0, requested = 0, version = 0;
all("[hidden]", slider).forEach(item => item.hidden = false);
function changeScene(step) {
  requested = (requested + step + scenes.length) % scenes.length;
  scrub.value = requested + 1;
  scrub.setAttribute("aria-valuetext", (requested + 1) + " из " + scenes.length + ", " + scenes[requested].title);
  $(".position i").style.setProperty("--offset", requested * 100 + "%");
  const item = scenes[requested], id = ++version;
  const img = new Image();
  img.draggable = false;
  img.alt = item.alt;
  img.onload = () => {
    if (version !== id) return;
    sceneIndex = requested;
    const previous = stage.lastElementChild;
    img.className = "frame";
    stage.replaceChildren(previous, img);
    if (motion()) {
      // Both layers carry a mask. Fade the old one all the way out before removing it.
      const initial = getComputedStyle(previous).opacity;
      previous.getAnimations().forEach(animation => animation.cancel());
      previous.animate([{opacity:initial}, {opacity:0}], {duration:490, fill:"forwards"});
      const transition = img.animate([{opacity: 0, transform: "scale(1.035)"}, {opacity: 1, transform: "scale(1)"}],
        {duration: 490, easing: "cubic-bezier(.2,.72,.24,1)"});
      transition.onfinish = transition.oncancel = () => previous.remove();
    } else previous.remove();
    const caption = $(".scene-name");
    caption.textContent = item.title;
    if (motion()) caption.animate([{opacity:0,transform:"translateY(4px)"},{opacity:1,transform:"none"}], {duration:260});
  };
  img.onerror = () => {
    if (version !== id) return;
    $(".scene-name").textContent = "Фото недоступно";
  };
  img.src = item.src;
}
$(".prev").onclick = () => changeScene(-1);
$(".next").onclick = () => changeScene(1);
$(".enlarge").onclick = () => view(scenes, sceneIndex);
scrub.oninput = () => changeScene(Number(scrub.value) - requested - 1);
slider.onkeydown = event => {
  if (event.target === scrub) return;
  if (event.key === "ArrowRight") changeScene(1);
  if (event.key === "ArrowLeft") changeScene(-1);
};

// Keep focus inside the modal during its exit. Native close restores the opener.
const closing = new WeakMap();
function dismiss(dialog) {
  if (closing.has(dialog)) return closing.get(dialog);
  if (!motion()) { dialog.close(); return Promise.resolve(); }
  const {transform, opacity} = getComputedStyle(dialog);
  const start = {transform, opacity};
  const leaving = {opacity:0, transform:"translateY(12px) scale(.99)"};
  if (dialog === box) {
    sequence++;
    clearTimeout(loadingHint);
    const photo = $("img", media);
    if (!photo.hidden && photo.naturalWidth) {
      const {transform, opacity} = getComputedStyle(photo);
      photo.getAnimations().forEach(animation => animation.cancel());
      photo.animate([{transform, opacity}, thumbnailState(photo)], {
        duration:280, easing:"cubic-bezier(.36,0,.27,1)", fill:"forwards"
      });
    }
    leaving.transform = "none";
  } else if (dialog === drawer) {
    leaving.transform = "translateX(100%)";
    leaving.opacity = 1;
  }
  dialog.classList.add("leaving");
  const exit = dialog.animate([start, leaving], {
    duration: 300, easing:"cubic-bezier(.36,0,.27,1)", fill:"forwards"
  });
  const finished = exit.finished.catch(() => {}).then(() => {
    if (dialog.open) dialog.close();
    exit.cancel();
    dialog.classList.remove("leaving");
    closing.delete(dialog);
  });
  closing.set(dialog, finished);
  return finished;
}
all("dialog").forEach(dialog => {
  $(".modal-close", dialog).onclick = () => dismiss(dialog);
  dialog.addEventListener("cancel", event => {
    if (!motion() || !event.cancelable) return;
    event.preventDefault();
    dismiss(dialog);
  });
  dialog.addEventListener("click", event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dismiss(dialog);
  });
});

const box = $(".lightbox"), media = $(".lightbox-media"), album = $(".album-dialog");
let pictures = [], current = 0, sequence = 0;
let origin, openingIndex, loadingHint;
function thumbnailState(image) {
  // Only zoom back into the original thumbnail if it still represents this photo.
  const tile = origin?.getBoundingClientRect();
  if (current !== openingIndex || !tile?.width || tile.bottom < 0 || tile.top > innerHeight || origin === stage)
    return {transform:"scale(.96)", opacity:.25};
  const frame = media.getBoundingClientRect();
  const dx = tile.x + tile.width / 2 - frame.x - frame.width / 2;
  const dy = tile.y + tile.height / 2 - frame.y - frame.height / 2;
  const scale = Math.min(tile.width / image.naturalWidth, tile.height / image.naturalHeight) /
    Math.min(frame.width / image.naturalWidth, frame.height / image.naturalHeight);
  return {transform: "translate(" + dx + "px," + dy + "px) scale(" + scale + ")", opacity:.65};
}
function showPhoto(index, opening = false) {
  if (closing.has(box)) return;
  const direction = index < current ? -1 : 1;
  const id = ++sequence;
  current = (index + pictures.length) % pictures.length;
  const photo = pictures[current];
  $(".lightbox-title").textContent = photo.title;
  $(".lightbox-count").textContent = (current + 1) + " / " + pictures.length;
  $(".retry").hidden = true;
  clearTimeout(loadingHint);
  $("p", media).textContent = "";
  const old = $("img", media);
  if (opening && origin?.naturalWidth) {
    old.src = origin.currentSrc;
    old.alt = photo.alt;
    old.hidden = false;
    if (motion()) old.animate([thumbnailState(origin), {opacity:1,transform:"none"}],
      {duration:390, easing:"cubic-bezier(.2,.72,.24,1)"});
  } else if (opening) old.hidden = true;
  if (old.hidden || !old.naturalWidth) {
    loadingHint = setTimeout(() => $("p", media).textContent = "Загружаем фото…", 350);
  }
  const image = new Image();
  image.alt = photo.alt;
  image.onload = () => {
    if (sequence !== id) return;
    clearTimeout(loadingHint);
    $("p", media).textContent = "";
    // Keep the zoom in progress when the full-resolution image replaces its preview.
    if (opening && !old.hidden && old.naturalWidth) {
      old.src = image.src;
      preloadNeighbours();
      return;
    }
    all("img.retiring", media).forEach(item => item.remove());
    old.replaceWith(image);
    if (motion()) {
      if (!opening && !old.hidden && old.naturalWidth) {
        const {transform,opacity} = getComputedStyle(old);
        old.className = "retiring";
        old.alt = "";
        media.append(old);
        old.getAnimations().forEach(animation => animation.cancel());
        const fade = old.animate([{transform,opacity}, {transform,opacity:0}], {duration:220, fill:"forwards"});
        fade.onfinish = fade.oncancel = () => old.remove();
      }
      const start = opening ? thumbnailState(image) : {opacity: .3, transform: "translateX(" + direction * 24 + "px)"};
      image.animate([start, {opacity:1,transform:"none"}],
        {duration:opening ? 390 : 230, easing:"cubic-bezier(.2,.72,.24,1)"});
    }
    preloadNeighbours();
  };
  image.onerror = () => {
    if (id !== sequence) return;
    clearTimeout(loadingHint);
    old.hidden = true;
    $("p", media).textContent = "Не удалось открыть фото";
    $(".retry").hidden = false;
  };
  image.src = photo.src;
}
function preloadNeighbours() {
  if (light || document.hidden) return;
  for (const step of [-1, 1]) {
    const other = new Image();
    other.fetchPriority = "low";
    other.src = pictures[(current + step + pictures.length) % pictures.length].src;
  }
}
function view(list, i, thumbnail = stage) {
  if (box.open || closing.has(album)) return;
  origin = thumbnail;
  openingIndex = i;
  pictures = list;
  box.showModal();
  showPhoto(i, true);
}
box.addEventListener("close", () => {
  if (box.open) return;
  clearTimeout(loadingHint);
  all("img.retiring", media).forEach(item => item.remove());
  $("img", media).getAnimations().forEach(animation => animation.cancel());
  origin = null;
  sequence++;
  pictures = [];
  $("img", media).removeAttribute("src");
});
$(".retry").onclick = () => showPhoto(current);
$(".lightbox-prev").onclick = () => showPhoto(current - 1);
$(".lightbox-next").onclick = () => showPhoto(current + 1);
box.onkeydown = event => {
  if (event.key === "ArrowRight") showPhoto(current + 1);
  if (event.key === "ArrowLeft") showPhoto(current - 1);
};
function swipe(surface, move) {
  let start;
  surface.addEventListener("pointerdown", e => {
    if (!e.isPrimary || e.button !== 0 || e.target.closest("button")) return;
    surface.setPointerCapture(e.pointerId);
    start = {id:e.pointerId, x:e.clientX, y:e.clientY};
  });
  surface.addEventListener("lostpointercapture", () => start = null);
  surface.addEventListener("pointerup", e => {
    if (!start || e.pointerId !== start.id) return;
    const dx = start.x - e.clientX, dy = start.y - e.clientY;
    if (Math.abs(dx) > Math.max(40, Math.abs(dy) * 1.4)) move(Math.sign(dx));
    start = null;
  });
}
swipe(media, step => showPhoto(current + step));
swipe(stage, changeScene);
works.forEach((button, i) => button.onclick = () => view(performances, i, $("img", button)));

const grid = $(".album-grid"), photos = $(".album-photos");
function thumb(src, title, action) {
  const button = document.createElement("button"), img = new Image();
  img.loading = "lazy";
  img.width = 480;
  img.height = 320;
  img.decoding = "async";
  img.alt = title;
  img.onload = () => img.classList.add("ready");
  img.onerror = () => img.alt = "Превью недоступно. " + title;
  img.src = src;
  button.append(img);
  button.onclick = action;
  return button;
}
function openAlbum(title, items) {
  $(".album-title").textContent = title;
  photos.replaceChildren(...items.map((item, i) => {
    const button = thumb(item.thumb, item.alt, () => view(items, i, $("img", button)));
    button.className = "album-photo";
    return button;
  }));
  album.showModal();
  album.scrollTop = 0;
}
album.onclose = () => { if (!album.open) photos.replaceChildren(); };
if (window.ResizeObserver) {
  new ResizeObserver(() => {
    album.style.setProperty("--head-height", $(".album-head").offsetHeight + "px");
  }).observe($(".album-head"));
}
function loadAlbums() {
  const script = document.createElement("script");
  script.src = "albums.generated.js";
  script.onerror = () => {
    const retry = document.createElement("button");
    retry.textContent = "Не удалось загрузить фотоархив. Повторить";
    retry.onclick = loadAlbums;
    grid.replaceChildren(retry);
  };
  script.onload = () => {
    grid.replaceChildren();
    window.PHOTO_ALBUMS.forEach(({title, cover, photos}, index) => {
      // Preserve the published selection in the first rehearsal album.
      const items = photos.slice(index === 0 ? 2 : 0).map((photo, i) => ({
        ...photo, title, alt: title + ", фотография " + (i + 1)
      }));
      const button = thumb(cover, "", () => openAlbum(title, items));
      button.className = "album-card";
      const text = document.createElement("span");
      const heading = document.createElement("b");
      heading.textContent = title;
      text.append(heading);
      button.append(text);
      grid.append(button);
      observer?.observe(button);
    });
  };
  document.head.append(script);
}
if (window.IntersectionObserver) {
  const near = new IntersectionObserver(entries => {
    if (!entries[0].isIntersecting) return;
    near.disconnect();
    loadAlbums();
  }, {rootMargin: "900px"});
  near.observe($("#archive"));
} else loadAlbums();

const frame = $(".video-frame"), play = $(".play"), stop = $(".stop");
const playerStatus = $(".player-status");
let playerTimer;
play.hidden = false;
function stopVideo() {
  clearTimeout(playerTimer);
  playerStatus.textContent = "";
  $("iframe", frame)?.remove();
  stop.hidden = true;
  play.hidden = false;
}
play.onclick = () => {
  const iframe = document.createElement("iframe");
  iframe.title = "Видео театра танца «Зеркальный мир»";
  iframe.allowFullscreen = true;
  const suggestLink = () => {
    playerStatus.textContent = "Если видео не загрузилось, откройте его по ссылке на Rutube.";
  };
  playerTimer = setTimeout(suggestLink, 10000);
  iframe.onerror = suggestLink;
  iframe.onload = () => {
    if (!iframe.isConnected) return;
    clearTimeout(playerTimer);
    playerStatus.textContent = "";
  };
  iframe.src = frame.dataset.player;
  play.hidden = true;
  stop.hidden = false;
  if (motion()) iframe.animate([{opacity:0}, {opacity:1}], {duration:280});
  frame.append(iframe);
  iframe.focus();
};
stop.onclick = async () => {
  const iframe = $("iframe", frame);
  if (motion() && iframe) {
    const fade = iframe.animate([{opacity:1},{opacity:0}], {duration:240, fill:"forwards"});
    await fade.finished.catch(() => {});
    if (!iframe.isConnected) return;
  }
  stopVideo();
  play.focus();
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopVideo();
  else onScroll();
});
addEventListener("pagehide", stopVideo);
if (window.IntersectionObserver) new IntersectionObserver(entries => {
  if (!entries[0].isIntersecting && !document.fullscreenElement) stopVideo();
}).observe(frame);

// Keep the native disclosure open until the collapse has finished. Reverse
// the same timeline on rapid clicks instead of restarting at full height.
const reviews = $(".visit .more");
const rows = $(".reviews-grid", reviews);
let folding;
$("summary", reviews).addEventListener("click", event => {
  if (!motion()) return;
  event.preventDefault();
  if (folding) {
    folding.reverse();
    return;
  }
  const expanded = reviews.open;
  reviews.open = true;
  const height = rows.offsetHeight;
  folding = rows.animate([
    {height:"0px", opacity:0, overflow:"hidden", paddingBlock:"0px"},
    {height:height + "px", opacity:1, overflow:"hidden", paddingBlock:"20px"}
  ], {duration:420, easing:"cubic-bezier(.36,0,.26,1)", fill:"both"});
  if (expanded) folding.reverse();
  folding.finished.then(() => {
    reviews.open = folding.playbackRate > 0;
    folding.cancel();
  }, () => {}).finally(() => { folding = null; });
});
