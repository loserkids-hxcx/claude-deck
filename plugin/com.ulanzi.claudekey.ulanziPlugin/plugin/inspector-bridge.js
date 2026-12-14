"use strict";

/**
 * Loopback (127.0.0.1) HTTP channel between the Property Inspector and the plugin.
 * Ulanzi Studio does not reliably forward sendToPropertyInspector, so the panel polls here.
 *
 * - Random port + random per-session token, written to libs/bridge-port.js (git-ignored).
 * - Every endpoint requires the token.
 * Copied from Orca Deck (MIT, same author).
 */

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

class InspectorBridge {
  constructor({ pluginRoot, logger = () => {}, statusProvider, actionHandler }) {
    this.pluginRoot = pluginRoot;
    this.logger = logger;
    this.statusProvider = statusProvider;
    this.actionHandler = actionHandler;
    this.token = crypto.randomBytes(16).toString("hex");
    this.server = null;
    this.port = 0;
    this.portFile = path.join(pluginRoot, "libs", "bridge-port.js");
  }

  start() {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => this._handle(req, res));
      server.on("error", (err) => {
        this.logger("error", `InspectorBridge: ${err.message}`);
        reject(err);
      });
      server.listen(0, "127.0.0.1", () => {
        this.server = server;
        this.port = server.address().port;
        try {
          fs.writeFileSync(this.portFile, `window.__CLAUDE_DECK_BRIDGE__ = ${JSON.stringify({ port: this.port, token: this.token })};\n`, "utf8");
        } catch (err) {
          this.logger("warn", `Could not write bridge-port.js: ${err.message}`);
        }
        resolve(this.port);
      });
    });
  }

  _json(res, code, obj) {
    res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(obj));
  }

  _handle(req, res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    let url;
    try {
      url = new URL(req.url, "http://127.0.0.1");
    } catch {
      this._json(res, 400, { error: "bad url" });
      return;
    }

    if (req.method === "GET" && url.pathname === "/health") {
      if (url.searchParams.get("token") !== this.token) return this._json(res, 403, { error: "invalid token" });
      return this._json(res, 200, this.statusProvider(url.searchParams.get("actionid") || ""));
    }

    if (req.method !== "POST" || url.pathname !== "/action") return this._json(res, 404, { error: "not found" });

    const chunks = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      if (total > 65536) req.destroy();
      else chunks.push(c);
    });
    req.on("end", async () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        if (body.token !== this.token) return this._json(res, 403, { error: "invalid token" });
        const result = await this.actionHandler(body);
        this._json(res, 200, { ok: true, result, status: this.statusProvider(body.actionid || "") });
      } catch (err) {
        this._json(res, 400, { error: String(err?.message || "invalid request").slice(0, 200) });
      }
    });
  }

  stop() {
    try { this.server?.close(); } catch { /* ignore */ }
    this.server = null;
    try { fs.unlinkSync(this.portFile); } catch { /* ignore */ }
  }
}

module.exports = { InspectorBridge };
