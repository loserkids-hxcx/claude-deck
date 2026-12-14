(function () {
  "use strict";

  // Painel da tecla. Adaptado do Orca Deck (MIT, mesmo autor).
  // Configurações: WebSocket do Studio (getSettings/setSettings).
  // Status e ações: canal HTTP local do plugin (libs/bridge-port.js, com token).

  const qs = new URLSearchParams(window.location.search);
  const ADDRESS = qs.get("address") || "127.0.0.1";
  const PORT = qs.get("port") || "3906";
  const ACTIONID = qs.get("actionid") || "";
  const KEY = qs.get("key") || "";
  const UUID = qs.get("uuid") || "com.loserkids.deck.claude.launch";

  let ws = null;
  let form = null;
  let settings = {};
  let statusHandler = null;
  let fillHook = null;
  let statusTimer = null;
  const storageKey = `claude-deck-pi:${ACTIONID || KEY || "default"}`;

  function send(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  function loadBridge() {
    return new Promise((resolve) => {
      const old = document.getElementById("bridge-script");
      if (old) old.remove();
      const s = document.createElement("script");
      s.id = "bridge-script";
      s.src = `../libs/bridge-port.js?t=${Date.now()}`;
      s.onload = () => resolve(window.__CLAUDE_DECK_BRIDGE__ || null);
      s.onerror = () => resolve(window.__CLAUDE_DECK_BRIDGE__ || null);
      document.head.appendChild(s);
    });
  }

  async function bridge() {
    return window.__CLAUDE_DECK_BRIDGE__ || (await loadBridge());
  }

  // Idioma: o plugin decide (config.json ou idioma do Studio) e informa em status.lang.
  // Textos fixos: o HTML traz o pt e um atributo data-en com o en (data-en-placeholder, data-en-title).
  let lang = (navigator.language || "").toLowerCase().startsWith("pt") ? "pt" : "en";
  try { lang = localStorage.getItem("claude-deck-pi:lang") || lang; } catch { /* ignore */ }
  const T = (pt, en) => (lang === "en" ? en : pt);

  function applyLang() {
    document.documentElement.lang = lang === "en" ? "en" : "pt-BR";
    document.querySelectorAll("[data-en]").forEach((el) => {
      if (el.dataset.pt == null) el.dataset.pt = el.innerHTML;
      el.innerHTML = lang === "en" ? el.dataset.en : el.dataset.pt;
    });
    for (const attr of ["placeholder", "title"]) {
      document.querySelectorAll(`[data-en-${attr}]`).forEach((el) => {
        const key = "pt" + attr[0].toUpperCase() + attr.slice(1);
        if (el.dataset[key] == null) el.dataset[key] = el.getAttribute(attr) || "";
        el.setAttribute(attr, lang === "en" ? el.getAttribute(`data-en-${attr}`) : el.dataset[key]);
      });
    }
  }

  function setLang(next) {
    if (next !== "pt" && next !== "en") return;
    if (next === lang && document.documentElement.dataset.langDone) return;
    lang = next;
    document.documentElement.dataset.langDone = "1";
    try { localStorage.setItem("claude-deck-pi:lang", lang); } catch { /* ignore */ }
    applyLang();
    renderBadge(lastBadge);
  }

  let failedPolls = 0;
  function showPluginDown(down) {
    let box = document.getElementById("plugin-down");
    if (!down) { if (box) box.remove(); return; }
    if (box) return;
    const card = document.querySelector(".pi-wrap .card");
    if (!card) return;
    box = document.createElement("div");
    box.id = "plugin-down";
    box.className = "status-box";
    box.innerHTML = T(
      '<span class="badge err">PLUGIN PARADO</span>O serviço do plugin não responde. Feche o Ulanzi Studio (ícone da bandeja › Sair), espere uns 30 s e abra de novo.',
      '<span class="badge err">PLUGIN STOPPED</span>The plugin service is not responding. Quit Ulanzi Studio (tray icon › Exit), wait about 30 s and open it again.'
    );
    card.appendChild(box);
  }

  async function pollStatus() {
    const info = await loadBridge();
    try {
      if (!info || !info.port) throw new Error("sem canal");
      const res = await fetch(`http://127.0.0.1:${info.port}/health?actionid=${encodeURIComponent(ACTIONID)}&token=${encodeURIComponent(info.token)}&t=${Date.now()}`);
      if (!res.ok) throw new Error(String(res.status));
      const payload = await res.json();
      failedPolls = 0;
      showPluginDown(false);
      if (payload && payload.lang) setLang(payload.lang);
      if (statusHandler) statusHandler(payload);
      return payload;
    } catch {
      if (++failedPolls >= 2) showPluginDown(true);
      return null;
    }
  }

  /** POST /action ao plugin; devolve o resultado (ou null). */
  async function call(type, extra = {}) {
    const info = await bridge();
    if (!info || !info.port) { showPluginDown(true); return null; }
    try {
      const res = await fetch(`http://127.0.0.1:${info.port}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...extra, type, actionid: ACTIONID, token: info.token }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data && data.status && data.status.lang) setLang(data.status.lang);
      if (data && data.status && statusHandler) statusHandler(data.status);
      return data ? data.result : null;
    } catch {
      showPluginDown(true);
      return null;
    }
  }

  let lastBadge = "connecting";
  function renderBadge(state) {
    lastBadge = state;
    const el = document.getElementById("conn-status");
    if (!el) return;
    el.innerHTML = {
      connecting: T("Conectando…", "Connecting…"),
      open: T('<span class="badge ok">CONECTADO</span>Ulanzi Studio', '<span class="badge ok">CONNECTED</span>Ulanzi Studio'),
      error: T('<span class="badge err">ERRO</span>Sem conexão com o Studio', '<span class="badge err">ERROR</span>No connection to Studio'),
      closed: T('<span class="badge warn">DESCONECTADO</span>Reconectando…', '<span class="badge warn">DISCONNECTED</span>Reconnecting…'),
    }[state] || "";
  }

  function getFormValues(root) {
    const out = {};
    root.querySelectorAll("[name]").forEach((el) => {
      if (el.type === "checkbox") out[el.name] = el.checked;
      else if (el.type === "radio") { if (el.checked) out[el.name] = el.value; }
      else out[el.name] = el.value;
    });
    return out;
  }

  function setFormValues(values, root) {
    if (!root) return;
    root.querySelectorAll("[name]").forEach((el) => {
      if (!Object.prototype.hasOwnProperty.call(values, el.name)) return;
      const v = values[el.name];
      if (el.type === "checkbox") el.checked = v !== false && v !== "false";
      else if (el.type === "radio") el.checked = el.value === String(v);
      else el.value = v == null ? "" : String(v);
    });
    if (fillHook) fillHook(values);
  }

  function saveSettings() {
    if (!form) return;
    settings = Object.assign({}, settings, getFormValues(form));
    try { localStorage.setItem(storageKey, JSON.stringify(settings)); } catch { /* ignore */ }
    send({ cmd: "setSettings", uuid: UUID, actionid: ACTIONID, key: KEY, settings });
    setTimeout(pollStatus, 300);
  }

  let debounce = null;
  function saveDebounced() {
    clearTimeout(debounce);
    debounce = setTimeout(saveSettings, 300);
  }

  function connect() {
    try {
      const cached = JSON.parse(localStorage.getItem(storageKey) || "{}");
      if (cached && typeof cached === "object") {
        settings = Object.assign({}, cached, settings);
        setFormValues(settings, form);
      }
    } catch { /* ignore */ }

    ws = new WebSocket(`ws://${ADDRESS}:${PORT}`);
    ws.onopen = () => {
      renderBadge("open");
      send({ code: 0, cmd: "connected", uuid: UUID, actionid: ACTIONID, key: KEY });
      send({ cmd: "getSettings", uuid: UUID, actionid: ACTIONID, key: KEY });
      pollStatus();
      clearInterval(statusTimer);
      statusTimer = setInterval(pollStatus, 2000);
    };
    ws.onerror = () => renderBadge("error");
    ws.onclose = () => {
      clearInterval(statusTimer);
      renderBadge("closed");
      setTimeout(connect, 1500);
    };
    ws.onmessage = (evt) => {
      let msg;
      try { msg = JSON.parse(evt.data); } catch { return; }
      if (!msg || typeof msg !== "object") return;
      if (msg.cmd === "add" && msg.param && typeof msg.param === "object") {
        settings = Object.assign({}, msg.param);
        setFormValues(settings, form);
      } else if ((msg.cmd === "paramfromapp" && msg.param) || (msg.cmd === "didReceiveSettings" && msg.settings)) {
        settings = Object.assign({}, settings, msg.param || msg.settings);
        setFormValues(settings, form);
      }
    };
  }

  window.ClaudePI = {
    init({ onStatus, onFormFilled } = {}) {
      statusHandler = onStatus || null;
      fillHook = onFormFilled || null;
      applyLang();
      renderBadge("connecting");
      form = document.getElementById("pi-form");
      if (form) {
        form.addEventListener("input", saveDebounced);
        form.addEventListener("change", saveSettings);
      }
      connect();
    },
    call,
    T,
    lang: () => lang,
    save: saveSettings,
    settings: () => Object.assign({}, settings),
  };
})();
