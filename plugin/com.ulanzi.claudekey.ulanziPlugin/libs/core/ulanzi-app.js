"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { WebSocketClient } = require("./ws-client");

const RUN_DEDUPE_MS = 250;
const STALE_PRESS_MS = 5000;

class BaseAction {
  constructor(app, event) {
    this.app = app;
    this.uuid = event.uuid;
    this.actionid = event.actionid;
    this.key = event.key || "";
    this.controller = event.controller || "Keypad";
    this.device = event.device || "";
    this.active = true;
    this.settings = {};
    this.updateSettings(event.param || {});
  }

  updateSettings(param) {
    this.settings = Object.assign({}, this.settings, param || {});
    this.onSettings();
  }

  onSettings() {}

  setActive(active) {
    this.active = active !== false;
    if (this.active) this.onActivated();
  }

  onActivated() {}

  destroy() {}
}

/**
 * Shared Ulanzi Studio host client (Protocol V3.0 / V3.1 compatible).
 * Handles WebSocket lifecycle, reconnect, key/dial deduplication, display caching, and logging.
 */
class DeckApp {
  constructor({ pluginUuid, pluginRoot, createAction, longPressMs = 550 }) {
    const argv = process.argv.slice(2);
    this.pluginUuid = pluginUuid;
    this.pluginRoot = pluginRoot;
    this.createAction = createAction;
    this.longPressMs = longPressMs;

    this.address = argv[0] || "127.0.0.1";
    this.port = Number(argv[1] || 3906);
    this.language = String(argv[2] || "en");
    this.softwareVersion = argv[3] || "";

    this.ws = null;
    this.actions = new Map();
    this.globalSettings = {};
    this.globalSettingsRequested = false;
    this.lastDisplaySignature = new Map();
    this.reconnectTimer = null;
    this.reconnectDelay = 1000;
    this.debugLogPath = path.join(this.pluginRoot, "debug.log");
    this._installCrashGuards();
  }

  _installCrashGuards() {
    if (this._guardsInstalled) return;
    this._guardsInstalled = true;
    process.on("uncaughtException", (err) => {
      this.log("error", `uncaughtException: ${err?.stack || err}`);
    });
    process.on("unhandledRejection", (reason) => {
      this.log("error", `unhandledRejection: ${reason?.stack || reason}`);
    });
  }

  _safeCall(label, fn) {
    try {
      Promise.resolve(fn()).catch((err) => {
        this.log("error", `${label} failed: ${err?.stack || err}`);
      });
    } catch (err) {
      this.log("error", `${label} threw: ${err?.stack || err}`);
    }
  }

  log(level, message) {
    try {
      try {
        const stat = fs.statSync(this.debugLogPath);
        if (stat.size > 512 * 1024) fs.unlinkSync(this.debugLogPath);
      } catch {
        /* ignore missing file */
      }
      fs.appendFileSync(this.debugLogPath, `[${new Date().toISOString()}] [${level}] ${message}\n`);
    } catch {
      /* never throw from logging */
    }
    this.send({
      cmd: "logMessage",
      uuid: this.pluginUuid,
      message: String(message),
      level,
    });
  }

  connect() {
    this.ws = new WebSocketClient(`ws://${this.address}:${this.port}`);
    this.ws.on("open", () => {
      this.reconnectDelay = 1000;
      this.lastDisplaySignature.clear();
      this.send({
        code: 0,
        cmd: "connected",
        uuid: this.pluginUuid,
      });
      this.log("info", `Connected to Ulanzi Studio ws://${this.address}:${this.port} (host=${this.softwareVersion || "unknown"})`);
    });

    this.ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw);
        this._handleMessage(msg);
      } catch (err) {
        this.log("error", `Malformed host message: ${err?.message || err}`);
      }
    });

    this.ws.on("error", (err) => {
      this.log("warn", `WebSocket error: ${err?.message || err}`);
      this._scheduleReconnect();
    });

    this.ws.on("close", () => {
      this.log("warn", "Ulanzi Studio connection closed");
      this.ws = null;
      this._scheduleReconnect();
    });

    this.ws.connect();
  }

  _scheduleReconnect() {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.reconnectDelay = Math.min(this.reconnectDelay * 1.5, 10000);
      this.connect();
    }, this.reconnectDelay);
  }

  send(payload) {
    if (!this.ws || !this.ws.connected) return false;
    return this.ws.sendJson(payload);
  }

  _handleMessage(msg) {
    if (!msg || !msg.cmd) return;
    switch (msg.cmd) {
      case "add":
        this._onAdd(msg);
        break;
      case "setactive":
        this._onSetActive(msg);
        break;
      case "clear":
        this._onClear(msg);
        break;
      case "keydown":
        this._onKeyInvoke(msg, "keydown");
        break;
      case "run":
        this._onKeyInvoke(msg, "run");
        break;
      case "keyup":
        this._onKeyUp(msg);
        break;
      case "dialdown":
        this._onDialDown(msg);
        break;
      case "dialup":
        this._onDialUp(msg);
        break;
      case "dialrotate":
        this._onDialRotate(msg);
        break;
      case "paramfromapp":
      case "didReceiveSettings":
        this._onSettingsUpdate(msg);
        break;
      case "didReceiveGlobalSettings":
        if (msg.settings && typeof msg.settings === "object") {
          this.globalSettings = Object.assign({}, this.globalSettings, msg.settings);
          for (const action of this.actions.values()) {
            this._safeCall("onGlobalSettings", () => action.onGlobalSettings?.(this.globalSettings));
          }
        }
        break;
      case "sendToPlugin":
        this._onInspectorMessage(msg);
        break;
      case "applicationDidLaunch":
      case "applicationDidTerminate":
        for (const action of this.actions.values()) {
          this._safeCall("onAppEvent", () => action.onAppEvent?.(msg));
        }
        break;
      default:
        break;
    }
  }

  _onAdd(msg) {
    const existing = this.actions.get(msg.actionid);
    if (existing) {
      this._updateActivation(existing, msg, true);
      return;
    }
    const action = this.createAction(this, msg);
    if (!action) {
      this.log("warn", `Unknown action UUID: ${msg.uuid}`);
      return;
    }
    this.actions.set(msg.actionid, action);
    this._safeCall("onActivated", () => action.onActivated());
    if (!this.globalSettingsRequested) {
      this.globalSettingsRequested = true;
      this.requestGlobalSettings();
    }
  }

  _onSetActive(msg) {
    const action = this.actions.get(msg.actionid);
    if (action) this._updateActivation(action, msg, msg.active !== false);
  }

  _updateActivation(action, msg, active) {
    const key = msg.key || action.key;
    const changed = action.active !== active || action.key !== key;
    if (changed) this.lastDisplaySignature.delete(action.actionid);
    action.key = key;
    if (changed && !active) this._safeCall("setActive(false)", () => action.setActive(false));
    if (msg.param) this._safeCall("updateSettings", () => action.updateSettings(msg.param));
    if (changed && active) this._safeCall("setActive(true)", () => action.setActive(true));
  }

  _onClear(msg) {
    const items = Array.isArray(msg.param) ? msg.param : [];
    for (const item of items) {
      const action = this.actions.get(item.actionid);
      if (action) {
        this._safeCall("destroy", () => action.destroy());
        this.actions.delete(item.actionid);
        this.lastDisplaySignature.delete(item.actionid);
      }
    }
  }

  _onKeyInvoke(msg, source) {
    const action = this.actions.get(msg.actionid);
    if (!action) return;
    const now = Date.now();
    const state = action._pressState || (action._pressState = { lastAt: 0, held: false, downAt: 0, longFired: false, timer: null });

    if (source === "keydown") {
      if (state.held && now - state.lastAt < STALE_PRESS_MS) return;
      state.held = true;
      state.lastAt = now;
      state.downAt = now;
      state.longFired = false;

      if (typeof action.onLongPress === "function") {
        clearTimeout(state.timer);
        state.timer = setTimeout(() => {
          if (!state.held) return;
          state.longFired = true;
          this._safeCall("onLongPress", () => action.onLongPress(msg));
        }, action.longPressMs || this.longPressMs);
        state.timer.unref();
      } else if (typeof action.invoke === "function") {
        this._safeCall("invoke", () => action.invoke(msg));
      }
      return;
    }

    if (now - state.lastAt < RUN_DEDUPE_MS) return;
    state.lastAt = now;
    if (typeof action.invoke === "function") {
      this._safeCall("invoke(run)", () => action.invoke(msg));
    }
  }

  _onKeyUp(msg) {
    const action = this.actions.get(msg.actionid);
    if (!action) return;
    const state = action._pressState;
    if (!state) return;
    clearTimeout(state.timer);
    const wasHeld = state.held;
    const longFired = state.longFired;
    state.held = false;

    if (wasHeld && !longFired && typeof action.onLongPress === "function" && typeof action.invoke === "function") {
      this._safeCall("invoke(tap)", () => action.invoke(msg));
    }
    if (typeof action.release === "function") {
      this._safeCall("release", () => action.release(msg));
    }
  }

  _onDialDown(msg) {
    const action = this.actions.get(msg.actionid);
    if (!action || typeof action.onDialDown !== "function") return;
    this._safeCall("onDialDown", () => action.onDialDown(msg));
  }

  _onDialUp(msg) {
    const action = this.actions.get(msg.actionid);
    if (!action || typeof action.onDialUp !== "function") return;
    this._safeCall("onDialUp", () => action.onDialUp(msg));
  }

  _normalizeRotate(raw) {
    const val = String(raw || "").replace(/\u2014/g, "-").toLowerCase().trim();
    if (val === "leftrotate") return "left";
    if (val === "rightrotate") return "right";
    return val;
  }

  _onDialRotate(msg) {
    const action = this.actions.get(msg.actionid);
    if (!action || typeof action.onDialRotate !== "function") return;
    const dir = this._normalizeRotate(msg.rotateEvent || msg.direction || msg.event);
    this._safeCall("onDialRotate", () => action.onDialRotate(dir, msg));
  }

  _onSettingsUpdate(msg) {
    const action = this.actions.get(msg.actionid);
    if (!action) return;
    const next = msg.settings || msg.param || {};
    this._safeCall("updateSettings", () => action.updateSettings(next));
  }

  _onInspectorMessage(msg) {
    const action = this.actions.get(msg.actionid);
    if (!action || typeof action.onInspectorMessage !== "function") return;
    this._safeCall("onInspectorMessage", () => action.onInspectorMessage(msg.payload || {}, msg));
  }

  _shouldEmit(action, signature) {
    if (!action.active) return false;
    if (this.lastDisplaySignature.get(action.actionid) === signature) return false;
    this.lastDisplaySignature.set(action.actionid, signature);
    return true;
  }

  setDataIcon(action, base64Data, title) {
    const sig = `data:${base64Data.slice(0, 64)}:${base64Data.length}:${title || ""}`;
    if (!this._shouldEmit(action, sig)) return false;
    return this.send({
      cmd: "state",
      param: {
        statelist: [
          {
            uuid: action.uuid,
            actionid: action.actionid,
            key: action.key,
            type: 1,
            data: base64Data,
            showtext: typeof title === "string",
            ...(typeof title === "string" ? { textdata: title } : {}),
          },
        ],
      },
    });
  }

  setGifPathIcon(action, gifPath, title) {
    const sig = `gifpath:${gifPath}:${title || ""}`;
    if (!this._shouldEmit(action, sig)) return false;
    return this.send({
      cmd: "state",
      param: {
        statelist: [
          {
            uuid: action.uuid,
            actionid: action.actionid,
            key: action.key,
            type: 4,
            gifpath: gifPath,
            showtext: typeof title === "string",
            ...(typeof title === "string" ? { textdata: title } : {}),
          },
        ],
      },
    });
  }

  setFeedback(action, layout) {
    const sig = `fb:${JSON.stringify(layout)}`;
    if (!this._shouldEmit(action, sig)) return false;
    return this.send({
      cmd: "setFeedback",
      uuid: action.uuid,
      actionid: action.actionid,
      key: action.key,
      layout,
    });
  }

  hotkey(keylist) {
    return this.send({
      cmd: "hotkey",
      keylist,
    });
  }

  toast(msg) {
    return this.send({ cmd: "toast", msg });
  }

  showAlert(action) {
    return this.send({
      cmd: "showAlert",
      uuid: action.uuid,
      actionid: action.actionid,
      key: action.key,
    });
  }

  setSettings(action, partial) {
    action.settings = Object.assign({}, action.settings, partial);
    return this.send({
      cmd: "setSettings",
      uuid: action.uuid,
      actionid: action.actionid,
      key: action.key,
      settings: action.settings,
    });
  }

  requestGlobalSettings() {
    const first = this.actions.values().next();
    const ctx = first.done ? {} : first.value;
    return this.send({
      cmd: "getGlobalSettings",
      uuid: this.pluginUuid,
      actionid: ctx.actionid || "",
      key: ctx.key || "",
    });
  }

  setGlobalSettings(partial) {
    this.globalSettings = Object.assign({}, this.globalSettings, partial);
    const first = this.actions.values().next();
    const ctx = first.done ? {} : first.value;
    return this.send({
      cmd: "setGlobalSettings",
      uuid: this.pluginUuid,
      actionid: ctx.actionid || "",
      key: ctx.key || "",
      settings: this.globalSettings,
    });
  }

  sendToPropertyInspector(action, payload) {
    return this.send({
      cmd: "sendToPropertyInspector",
      uuid: action.uuid,
      actionid: action.actionid,
      key: action.key,
      payload,
    });
  }
}

module.exports = { DeckApp, BaseAction };
