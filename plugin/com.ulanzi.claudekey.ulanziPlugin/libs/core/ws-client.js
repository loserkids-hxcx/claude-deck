"use strict";

/**
 * Minimal RFC 6455 WebSocket client for Node.js (zero external dependencies).
 * Designed for plaintext ws:// connections to the local Ulanzi Studio host.
 */

const http = require("node:http");
const crypto = require("node:crypto");
const { EventEmitter } = require("node:events");

const OP_CONT = 0x0;
const OP_TEXT = 0x1;
const OP_CLOSE = 0x8;
const OP_PING = 0x9;
const OP_PONG = 0xa;

class WebSocketClient extends EventEmitter {
  constructor(url) {
    super();
    const parsed = new URL(url);
    this.host = parsed.hostname || "127.0.0.1";
    this.port = Number(parsed.port || 80);
    this.path = (parsed.pathname || "/") + (parsed.search || "");
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentOpcode = 0;
    this.connected = false;
    this.closedByUs = false;
  }

  connect() {
    const key = crypto.randomBytes(16).toString("base64");
    const req = http.request({
      host: this.host,
      port: this.port,
      path: this.path,
      headers: {
        Host: `${this.host}:${this.port}`,
        Upgrade: "websocket",
        Connection: "Upgrade",
        "Sec-WebSocket-Key": key,
        "Sec-WebSocket-Version": "13",
      },
    });

    req.setTimeout(5000, () => {
      req.destroy(new Error("WebSocket handshake timeout"));
    });

    req.on("upgrade", (res, socket, head) => {
      const expected = crypto
        .createHash("sha1")
        .update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
        .digest("base64");
      if (res.headers["sec-websocket-accept"] !== expected) {
        socket.destroy();
        this.emit("error", new Error("Invalid Sec-WebSocket-Accept header"));
        return;
      }
      this.socket = socket;
      this.connected = true;
      req.setTimeout(0);
      socket.setNoDelay(true);
      socket.on("data", (chunk) => this._onData(chunk));
      socket.on("close", () => this._onClose());
      socket.on("error", (err) => this.emit("error", err));
      this.emit("open");
      if (head && head.length) {
        this._onData(head);
      }
    });

    req.on("error", (err) => this.emit("error", err));
    req.end();
    return this;
  }

  _onClose() {
    const wasConnected = this.connected;
    this.connected = false;
    if (wasConnected || !this.closedByUs) {
      this.emit("close", this.closedByUs ? 1000 : 1006);
    }
  }

  _onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        const hi = this.buffer.readUInt32BE(2);
        const lo = this.buffer.readUInt32BE(6);
        payloadLen = hi * 0x100000000 + lo;
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLen + payloadLen) return;

      const maskKey = masked ? this.buffer.subarray(offset, offset + 4) : null;
      offset += maskLen;

      let payload = this.buffer.subarray(offset, offset + payloadLen);
      this.buffer = this.buffer.subarray(offset + payloadLen);

      if (masked && maskKey) {
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i & 3];
        }
      }

      if (opcode === OP_CLOSE) {
        this.close();
        return;
      }
      if (opcode === OP_PING) {
        this._sendFrame(OP_PONG, payload);
        continue;
      }
      if (opcode === OP_PONG) {
        continue;
      }

      if (opcode !== OP_CONT) {
        this.fragmentOpcode = opcode;
        this.fragments = [payload];
      } else {
        this.fragments.push(payload);
      }

      if (fin) {
        const full = Buffer.concat(this.fragments);
        this.fragments = [];
        if (this.fragmentOpcode === OP_TEXT) {
          this.emit("message", full.toString("utf8"));
        }
      }
    }
  }

  _sendFrame(opcode, payloadBuffer) {
    if (!this.socket || !this.connected) return false;
    const len = payloadBuffer.length;
    const maskKey = crypto.randomBytes(4);
    let header;
    if (len < 126) {
      header = Buffer.alloc(6);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | len;
      maskKey.copy(header, 2);
    } else if (len < 65536) {
      header = Buffer.alloc(8);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(len, 2);
      maskKey.copy(header, 4);
    } else {
      header = Buffer.alloc(14);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 127;
      header.writeUInt32BE(Math.floor(len / 0x100000000), 2);
      header.writeUInt32BE(len >>> 0, 6);
      maskKey.copy(header, 10);
    }

    const masked = Buffer.allocUnsafe(len);
    for (let i = 0; i < len; i++) {
      masked[i] = payloadBuffer[i] ^ maskKey[i & 3];
    }
    try {
      this.socket.write(Buffer.concat([header, masked]));
      return true;
    } catch {
      return false;
    }
  }

  sendJson(obj) {
    return this._sendFrame(OP_TEXT, Buffer.from(JSON.stringify(obj), "utf8"));
  }

  close() {
    this.closedByUs = true;
    this.connected = false;
    if (this.socket) {
      try {
        this._sendFrame(OP_CLOSE, Buffer.alloc(0));
      } catch {
        /* ignore */
      }
      try {
        this.socket.destroy();
      } catch {
        /* ignore */
      }
      this.socket = null;
    }
  }
}

module.exports = { WebSocketClient };
