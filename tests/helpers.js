"use strict";

const path = require("node:path");

const PLUGIN = path.join(__dirname, "..", "plugin", "com.ulanzi.claudekey.ulanziPlugin", "plugin");

/** require de um módulo do plugin (plugin/com.ulanzi.claudekey.ulanziPlugin/plugin/<nome>). */
const plugin = (name) => require(path.join(PLUGIN, name));

module.exports = { plugin, PLUGIN };
