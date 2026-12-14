"use strict";

/**
 * Recebe os hooks do Claude Code em http://127.0.0.1:<porta>/claude-deck/hook (só loopback, com
 * token). Responde na hora e sem corpo, exceto o PermissionRequest: esse fica esperando a tecla
 * (onEvent recebe reply(body|null)). Se o Claude fechar a conexão antes (tempo limite do hook),
 * onDropped avisa.
 */

const http = require("node:http");
const { MARK } = require("./hooks-config");

const MAX_BODY = 1024 * 1024;

class HookServer {
  constructor({ port, token, onEvent, onDropped = () => {}, logger = () => {} }) {
    this.port = port;
    this.token = token;
    this.onEvent = onEvent;
    this.onDropped = onDropped;
    this.logger = logger;
    this.server = null;
    this.error = "";
  }

  start() {
    return new Promise((resolve) => {
      const server = http.createServer((req, res) => this.handle(req, res));
      server.on("error", (err) => {
        this.error = err.code === "EADDRINUSE" ? `porta ${this.port} em uso` : err.message;
        this.logger("error", `Servidor de hooks: ${this.error}`);
        resolve(false);
      });
      // pedidos de permissão podem esperar minutos
      server.requestTimeout = 0;
      server.headersTimeout = 30000;
      server.keepAliveTimeout = 5000;
      server.listen(this.port, "127.0.0.1", () => {
        this.server = server;
        this.error = "";
        this.logger("info", `Servidor de hooks em 127.0.0.1:${this.port}`);
        resolve(true);
      });
    });
  }

  handle(req, res) {
    const addr = req.socket.remoteAddress;
    if (addr !== "127.0.0.1" && addr !== "::ffff:127.0.0.1") return res.writeHead(403).end();
    if (req.method !== "POST" || req.url !== MARK) return res.writeHead(404).end();
    if (req.headers["x-claude-deck-token"] !== this.token) return res.writeHead(401).end();

    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) req.destroy();
      else chunks.push(c);
    });
    req.on("end", () => {
      let ev;
      try {
        ev = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        return res.writeHead(200).end();
      }
      const meta = {
        key: req.headers["x-deck-key"],
        entry: req.headers["x-deck-entry"],
        orca: req.headers["x-deck-orca"],
        pid: req.headers["x-deck-pid"],
      };

      if (ev && ev.hook_event_name === "PermissionRequest") {
        let done = false;
        const reply = (body) => {
          if (done) return;
          done = true;
          if (body) res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(body));
          else res.writeHead(200).end();
        };
        res.on("close", () => {
          if (!done) {
            done = true;
            this.onDropped(ev.session_id, reply);
          }
        });
        try {
          this.onEvent(ev, meta, reply);
        } catch (err) {
          this.logger("error", `hook PermissionRequest: ${err.stack || err}`);
          reply(null);
        }
        return;
      }

      res.writeHead(200).end();
      try {
        this.onEvent(ev, meta, null);
      } catch (err) {
        this.logger("error", `hook ${ev && ev.hook_event_name}: ${err.stack || err}`);
      }
    });
  }

  stop() {
    try {
      this.server?.close();
    } catch {
      /* ignore */
    }
    this.server = null;
  }
}

module.exports = { HookServer };
