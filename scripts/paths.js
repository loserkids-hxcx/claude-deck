"use strict";

const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const PLUGIN_DIR_NAME = "com.ulanzi.claudekey.ulanziPlugin";
const PLUGIN_ROOT = path.join(ROOT, "plugin", PLUGIN_DIR_NAME);
const PLUGIN_CODE = path.join(PLUGIN_ROOT, "plugin");
const DIST = path.join(ROOT, "dist");

module.exports = { ROOT, PLUGIN_DIR_NAME, PLUGIN_ROOT, PLUGIN_CODE, DIST };
