"use strict";

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { Worker } = require("node:worker_threads");
const { createHash } = require("node:crypto");

const WORKER_PATH = path.join(__dirname, "render-worker.js");

/**
 * Off-thread SVG -> PNG / animated GIF renderer with in-memory + disk caching.
 */
class ArtEngine {
  // Copiado do Orca Deck (MIT, mesmo autor); cache próprio para não misturar com o do Orca.
  constructor({ cacheDir = path.join(os.tmpdir(), "claude-deck-art-cache"), maxMemEntries = 128 } = {}) {
    this.cacheDir = cacheDir;
    this.maxMemEntries = maxMemEntries;
    this.worker = null;
    this.sequence = 0;
    this.pending = new Map();
    this.inflight = new Map();
    this.memCache = new Map();
    this.stopped = false;
  }

  _cacheKey(payload) {
    return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  }

  _remember(key, value) {
    this.memCache.delete(key);
    this.memCache.set(key, value);
    while (this.memCache.size > this.maxMemEntries) {
      const oldest = this.memCache.keys().next().value;
      this.memCache.delete(oldest);
    }
  }

  _runWorker(job) {
    if (this.stopped) return Promise.reject(new Error("ArtEngine stopped"));
    if (!this.worker) {
      const worker = new Worker(WORKER_PATH);
      this.worker = worker;
      worker.on("message", ({ id, result, error }) => {
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        clearTimeout(entry.timer);
        if (!this.pending.size) worker.unref();
        if (error) entry.reject(new Error(error));
        else entry.resolve(result);
      });
      const failAll = (err) => {
        if (this.worker !== worker) return;
        this.worker = null;
        for (const entry of this.pending.values()) {
          clearTimeout(entry.timer);
          entry.reject(err);
        }
        this.pending.clear();
      };
      worker.on("error", failAll);
      worker.on("exit", () => failAll(new Error("Render worker exited")));
      worker.unref();
    }

    return new Promise((resolve, reject) => {
      const id = ++this.sequence;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        if (!this.pending.size) this.worker?.unref();
        reject(new Error("Render worker timed out"));
      }, 15000);
      timer.unref();
      this.pending.set(id, { resolve, reject, timer });
      this.worker.ref();
      this.worker.postMessage({ id, job });
    });
  }

  async renderPngBase64(svg) {
    const key = this._cacheKey(["png", svg]);
    if (this.memCache.has(key)) return this.memCache.get(key);
    if (this.inflight.has(key)) return this.inflight.get(key);

    const promise = this._runWorker({ type: "png", svg })
      .then((res) => {
        this._remember(key, res.base64);
        return res.base64;
      })
      .finally(() => this.inflight.delete(key));

    this.inflight.set(key, promise);
    return promise;
  }

  async renderGifFile(frames, { fileNameHint = "anim", palette = null } = {}) {
    const key = this._cacheKey(["gif", frames, palette]);
    const outPath = path.join(this.cacheDir, `${fileNameHint}-${key.slice(0, 16)}.gif`);
    if (fs.existsSync(outPath)) return outPath;
    if (this.inflight.has(key)) return this.inflight.get(key);

    const promise = this._runWorker({ type: "gif", frames, outPath, palette })
      .then((res) => res.path)
      .finally(() => this.inflight.delete(key));

    this.inflight.set(key, promise);
    return promise;
  }

  stop() {
    this.stopped = true;
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error("ArtEngine stopped"));
    }
    this.pending.clear();
    this.worker?.terminate();
    this.worker = null;
  }
}

module.exports = { ArtEngine };
