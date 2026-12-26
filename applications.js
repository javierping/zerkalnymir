"use strict";

(() => {
  // A production URL and approved version must be set together at release.
  const API_BASE_URL = "";
  const CONSENT_VERSION = "draft-1";
  const automatic = Boolean(API_BASE_URL) && !CONSENT_VERSION.startsWith("draft-");
  const form = document.querySelector("#signup-form");
  const fields = form.elements;
  const submit = form.querySelector(".submit");
  const manual = form.querySelector(".manual");
  const status = document.querySelector("#form-status");
  const dialog = document.querySelector(".application-dialog");
  const message = dialog.querySelector("textarea");
  const success = document.querySelector(".success");
  const copyStatus = dialog.querySelector(".copy-status");
  const initialText = automatic ? "Отправить заявку" : "Подготовить заявку";
  let key, fingerprint, busy = false;

  if (!automatic) {
    form.querySelector(".agreement").hidden = true;
    fields.consent.required = false;
    form.querySelector(".mode-note").textContent =
      "Заполните поля, чтобы скопировать готовый текст.";
  }
  submit.textContent = initialText;
  if (!automatic) form.querySelector("legend").textContent = "Сообщение для театра";
  const toggle = document.querySelector(".manual-mode");
  const cloud = document.querySelector(".cloud");
  cloud.hidden = automatic;
  form.hidden = !automatic;
  toggle.hidden = automatic;
  const questionnaire = cloud.querySelector("iframe");
  if (!automatic) {
    // Yandex Forms reports its content height, including the confirmation screen.
    // Accept dimensions only from the actual embedded form, never from other frames.
    window.addEventListener("message", event => {
      if (event.origin !== "https://forms.yandex.ru" || event.source !== questionnaire.contentWindow) return;
      let payload = event.data;
      if (typeof payload === "string") {
        try { payload = JSON.parse(payload); } catch { return; }
      }
      const height = payload?.["iframe-height"];
      if (!Number.isFinite(height) || height < 1 || height > 6000) return;
      const next = Math.max(112, Math.ceil(height));
      if (questionnaire.style.height === next + "px") return;
      const bounds = questionnaire.getBoundingClientRect();
      const topInset = document.querySelector(".header").offsetHeight + 16;
      const reveal = bounds.height - next > 180 && bounds.bottom > topInset &&
        bounds.top < topInset && document.activeElement === questionnaire;
      questionnaire.style.height = next + "px";
      if (reveal) questionnaire.scrollIntoView({block:"start"});
    });
    const shortcut = document.querySelector(".message-shortcut");
    shortcut?.addEventListener("click", event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (toggle.getAttribute("aria-expanded") !== "true") toggle.click();
      toggle.focus({preventScroll:true});
      toggle.scrollIntoView({block:"start"});
    });
  }
  let fold;
  function settle() {
    form.hidden = toggle.getAttribute("aria-expanded") !== "true";
    fold?.cancel();
    fold = null;
  }
  window.addEventListener("resize", () => { if (fold) settle(); });
  toggle.onclick = () => {
    const opening = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", String(opening));
    toggle.focus({preventScroll: true});
    if (!form.animate || matchMedia("(prefers-reduced-motion: reduce)").matches ||
        document.documentElement.classList.contains("quiet")) return settle();
    if (fold) return fold.reverse();
    form.hidden = false;
    const height = form.getBoundingClientRect().height;
    const paddingBlock = getComputedStyle(form).paddingBlockStart;
    fold = form.animate([
      {height:"0px", paddingBlock:"0px", opacity:0, overflow:"clip"},
      {height:height + "px", paddingBlock, opacity:1, overflow:"clip"}
    ], {duration:320, easing:"cubic-bezier(.36,0,.26,1)", fill:"both"});
    if (!opening) fold.reverse();
    fold.onfinish = settle;
  };
  form.addEventListener("focusin", () => { if (fold) settle(); });

  function invalid(field, reason) {
    const id = "error-" + field.name;
    document.getElementById(id)?.remove();
    const hint = document.createElement("span");
    hint.className = "field-error";
    hint.id = id;
    hint.textContent = reason;
    const label = field.closest("label");
    label.append(hint);
    field.setAttribute("aria-invalid", "true");
    field.setAttribute("aria-describedby", [field.dataset.hint, id].filter(Boolean).join(" "));
    field.focus({preventScroll: true});
    label.scrollIntoView({block: "nearest", behavior: "instant"});
    return null;
  }

  // Keep the country code outside the editable part. A pasted international
  // number can include its own +7. Never silently truncate extra digits.
  fields.phone.addEventListener("input", () => {
    const field = fields.phone;
    const digits = field.value.replace(/[\s()–—-]/g, "").replace(/^\+7/, "");
    if (/^\d*$/.test(digits) && digits !== field.value) {
      const position = field.selectionStart;
      const tail = field.value.slice(position).replace(/\D/g, "").length;
      field.value = digits;
      const caret = Math.max(0, digits.length - tail);
      field.setSelectionRange(caret, caret);
    }
  });

  function readForm() {
    const name = fields.name.value.trim().replace(/\s+/g, " ");
    const age = fields.age.valueAsNumber;
    const phone = "+7" + fields.phone.value;
    const note = fields.message.value.trim();
    if (!name) return invalid(fields.name, "Введите ваше имя.");
    if (name.length > 100) return invalid(fields.name, "Достаточно указать только имя.");
    if (!fields.phone.value) return invalid(fields.phone, "Введите номер для связи.");
    if (!/^\+7\d{10}$/.test(phone))
      return invalid(fields.phone, "Проверьте номер. После +7 должно быть 10 цифр.");
    if (!fields.age.value) return invalid(fields.age, "Укажите возраст ребёнка.");
    if (!Number.isInteger(age) || age < 3 || age > 16)
      return invalid(fields.age, "Укажите возраст в полных годах от 3 до 16.");
    if (note.length > 1000) return invalid(fields.message, "Сократите комментарий до 1000 знаков.");
    if (automatic && !fields.consent.checked)
      return invalid(fields.consent, "Для отправки подтвердите согласие на обработку данных.");
    return {name, age, phone, message: note, consent: fields.consent.checked,
      consent_version: CONSENT_VERSION, website: fields.website.value};
  }
  form.addEventListener("input", ({target}) => {
    document.getElementById("error-" + target.name)?.remove();
    target.removeAttribute("aria-invalid");
    if (target.dataset.hint) target.setAttribute("aria-describedby", target.dataset.hint);
    else target.removeAttribute("aria-describedby");
    status.textContent = "";
    submit.textContent = initialText;
  });

  function prepare(data) {
    if (!data) return;
    copyStatus.textContent = "";
    message.value = [
      "Здравствуйте, Анна Александровна! Хочу записаться на просмотр в театр танца «Зеркальный мир».",
      "Имя родителя: " + data.name, "Возраст ребёнка: " + data.age,
      "Телефон для связи: " + data.phone, data.message && "Комментарий: " + data.message,
    ].filter(Boolean).join("\n");
    dialog.showModal();
  }
  manual.onclick = () => prepare(readForm());
  dialog.onclose = () => { message.value = ""; };
  dialog.querySelector(".application-copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(message.value);
      copyStatus.textContent = "Скопировано. Вставьте текст в чат и отправьте.";
    } catch {
      message.focus();
      message.select();
      copyStatus.textContent = "Скопируйте выделенный текст вручную.";
    }
  };

  function failed(reason) {
    status.dataset.tone = "error";
    status.textContent = reason;
    submit.textContent = "Повторить отправку";
    manual.hidden = false;
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy) return;
    const data = readForm();
    if (!data) return;
    if (!automatic) return prepare(data);
    busy = true;
    form.querySelector("fieldset").disabled = submit.disabled = true;
    manual.hidden = true;
    submit.textContent = "Отправляем…";
    status.dataset.tone = "info";
    status.textContent = "Идёт отправка…";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const current = JSON.stringify(data);
      if (fingerprint !== current) {
        key = crypto.randomUUID();
        fingerprint = current;
      }
      const url = new URL("/api/applications", API_BASE_URL);
      if (url.protocol !== "https:" && !["127.0.0.1", "localhost"].includes(url.hostname))
        throw new Error();
      const response = await fetch(url, {
        method: "POST", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
        headers: {"Content-Type": "application/json"}, signal: controller.signal,
        body: JSON.stringify({...data, idempotency_key: key}),
      });
      if (response.status === 429) return failed("Слишком много попыток. Повторите позже или напишите в MAX или Telegram.");
      if (response.status === 409) {
        fingerprint = null;
        return failed("Номер запроса уже занят. Проверьте данные и повторите отправку.");
      }
      if ([400,413,422].includes(response.status))
        return failed("Сервер отклонил заявку. Проверьте поля и версию согласия.");
      if (![200,201].includes(response.status)) throw new Error();
      const result = await response.json();
      if (result.ok !== true || !/^ZM-[A-Z0-9-]{6,40}$/.test(result.application_id)) throw new Error();
      const test = result.test_only === true;
      const title = test ? "Тестовая заявка принята" : "Заявка принята";
      success.querySelector("h3").textContent = title;
      success.querySelector(".receipt").textContent = "Номер " + result.application_id;
      success.querySelector(".response-time").hidden = test;
      status.dataset.tone = "ok";
      status.textContent = title + ". " + result.application_id;
      key = fingerprint = null;
      form.reset();
      submit.textContent = initialText;
      success.showModal();
    } catch {
      failed("Не получили подтверждение. Повторите отправку без изменения полей или передайте заявку вручную.");
    } finally {
      clearTimeout(timer);
      busy = false;
      form.querySelector("fieldset").disabled = submit.disabled = false;
    }
  });
})();
