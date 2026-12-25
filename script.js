"use strict";

const $ = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const light = navigator.connection?.saveData || navigator.deviceMemory <= 2 || navigator.hardwareConcurrency <= 2;
document.documentElement.classList.toggle("quiet", light);
const motion = () => !reduced.matches && !light && !document.hidden;

// Anchors and browser history keep their native behaviour.
const header = $(".header"), burger = $(".menu-btn"), nav = $(".nav");
const links = all(".nav a");
const menus = all(".nav details");
function setMenu(open) {
  document.body.classList.toggle("menu-open", open);
  burger.setAttribute("aria-expanded", String(open));
  burger.setAttribute("aria-label", open ? "Закрыть меню" : "Открыть меню");
  if (!open) menus.forEach(menu => menu.open = false);
}
burger.onclick = () => setMenu(burger.getAttribute("aria-expanded") !== "true");
menus.forEach(menu => menu.addEventListener("toggle", () => {
  if (menu.open) menus.filter(item => item !== menu).forEach(item => item.open = false);
}));
document.addEventListener("click", event => {
  if (!header.contains(event.target) || event.target.closest("a")) setMenu(false);
});
header.addEventListener("focusout", event => {
  if (!header.contains(event.relatedTarget)) setMenu(false);
});
header.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  const active = menus.find(menu => menu.open);
  if (active) {
    active.open = false;
    $("summary", active).focus();
  } else {
    setMenu(false);
    burger.focus();
  }
});
matchMedia("(max-width: 1050px)").onchange = () => setMenu(false);
let ticking = false;
const sections = links.map(a => $(a.hash));
function updateNav() {
  const edge = header.offsetHeight + 60;
  let index = -1, top = -Infinity;
  sections.forEach((section, i) => {
    const y = section.getBoundingClientRect().top;
    if (y <= edge && y > top) { index = i; top = y; }
  });
  header.classList.toggle("scrolled", scrollY > 24);
  links.forEach((link, i) => {
    if (index === i) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  });
  ticking = false;
}
function onScroll() {
  if (!ticking && !document.hidden) {
    ticking = true;
    requestAnimationFrame(updateNav);
  }
}
addEventListener("scroll", onScroll, {passive: true});
addEventListener("resize", onScroll);
updateNav();

if (motion() && window.IntersectionObserver) {
  const observer = new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      if (!motion()) continue;
      target.classList.add("enter");
      target.addEventListener("animationend", () => target.classList.remove("enter"), {once: true});
    }
  }, {rootMargin: "0px 0px -3%"});
  all(".reveal").forEach((el, i) => {
    if (el.matches(".work,.review,.person")) el.style.setProperty("--delay", (i % 3) * 55 + "ms");
    observer.observe(el);
  });
}

const works = all(".work");
const performances = works.map(button => ({
  src: button.dataset.src, alt: $("img", button).alt, title: $("b", button).textContent
}));
const slides = $(".slides"), order = [4, 0, 5];
let sceneIndex = 0;
slides.hidden = false;
function changeScene(step) {
  sceneIndex = (sceneIndex + step + order.length) % order.length;
  const item = performances[order[sceneIndex]];
  const img = new Image();
  img.alt = item.alt;
  img.onload = () => {
    if (item !== performances[order[sceneIndex]]) return;
    $(".scenery").replaceChildren(img);
    $(".scene-name").textContent = item.title;
    $(".position b").textContent = "0" + (sceneIndex + 1);
    $(".position i").style.setProperty("--offset", sceneIndex * 100 + "%");
    if (motion()) img.animate([{opacity: .45}, {opacity: 1}], {duration: 420});
  };
  img.onerror = () => $(".scene-name").textContent = "Фото недоступно";
  img.src = item.src;
}
$(".prev").onclick = () => changeScene(-1);
$(".next").onclick = () => changeScene(1);

all("dialog").forEach(dialog => {
  $(".modal-close", dialog).onclick = () => dialog.close();
  dialog.addEventListener("click", event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
});

const box = $(".lightbox"), media = $(".lightbox-media"), album = $(".album-dialog");
let pictures = [], current = 0, sequence = 0;
function showPhoto(index) {
  const id = ++sequence;
  current = (index + pictures.length) % pictures.length;
  const photo = pictures[current];
  $(".lightbox-title").textContent = photo.title;
  $(".lightbox-count").textContent = (current + 1) + " / " + pictures.length;
  $(".retry").hidden = true;
  $("p", media).textContent = "Загружаем фото…";
  $("img", media).hidden = true;
  const image = new Image();
  image.alt = photo.alt;
  image.onload = () => {
    if (sequence !== id) return;
    $("p", media).textContent = "";
    $("img", media).replaceWith(image);
    if (motion()) image.animate([{opacity: 0}, {opacity: 1}], {duration: 210});
    if (light || document.hidden) return;
    // Keep only the current frame in the DOM. The browser manages its own cache.
    for (const step of [-1, 1]) {
      const other = new Image();
      other.fetchPriority = "low";
      other.src = pictures[(current + step + pictures.length) % pictures.length].src;
    }
  };
  image.onerror = () => {
    if (id !== sequence) return;
    $("p", media).textContent = "Не удалось открыть фото";
    $(".retry").hidden = false;
  };
  image.src = photo.src;
}
function view(list, i) {
  pictures = list;
  box.showModal();
  showPhoto(i);
}
box.addEventListener("close", () => {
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
let touch;
media.addEventListener("touchstart", e => touch = e.touches.length === 1 ? e.touches[0] : null, {passive: true});
media.addEventListener("touchend", e => {
  if (!touch || e.touches.length) return;
  const dx = e.changedTouches[0].clientX - touch.clientX;
  const dy = e.changedTouches[0].clientY - touch.clientY;
  if (Math.abs(dx) > Math.max(45, Math.abs(dy) * 1.4)) showPhoto(current + Math.sign(-dx));
  touch = null;
}, {passive: true});
works.forEach((button, i) => button.onclick = () => view(performances, i));

const grid = $(".album-grid"), photos = $(".album-photos");
const plurals = new Intl.PluralRules("ru");
function count(n) {
  return n + " " + ({one:"фотография", few:"фотографии", many:"фотографий"})[plurals.select(n)];
}
function thumb(src, title, action) {
  const button = document.createElement("button"), img = new Image();
  img.loading = "lazy";
  img.decoding = "async";
  img.alt = title;
  img.onerror = () => img.alt = "Превью недоступно. " + title;
  img.src = src;
  button.append(img);
  button.onclick = action;
  return button;
}
function openAlbum(title, items) {
  $(".album-title").textContent = title;
  $(".album-total").textContent = count(items.length);
  photos.replaceChildren(...items.map((item, i) => {
    const button = thumb(item.thumb, item.alt, () => view(items, i));
    button.className = "album-photo";
    return button;
  }));
  album.showModal();
  album.scrollTop = 0;
}
album.onclose = () => photos.replaceChildren();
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
      const heading = document.createElement("b"), total = document.createElement("small");
      heading.textContent = title;
      total.textContent = count(items.length);
      text.append(heading, total);
      button.append(text);
      grid.append(button);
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
function stopVideo() {
  $("iframe", frame)?.remove();
  stop.hidden = true;
  play.hidden = false;
}
play.onclick = () => {
  const iframe = document.createElement("iframe");
  iframe.title = "Видео театра танца «Зеркальный мир»";
  iframe.allowFullscreen = true;
  iframe.src = frame.dataset.player;
  play.hidden = true;
  stop.hidden = false;
  frame.append(iframe);
  iframe.focus();
};
stop.onclick = () => { stopVideo(); play.focus(); };
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopVideo();
  else onScroll();
});
addEventListener("pagehide", stopVideo);
if (window.IntersectionObserver) new IntersectionObserver(entries => {
  if (!entries[0].isIntersecting && !document.fullscreenElement) stopVideo();
}).observe(frame);
