"use strict";

/**
 * Idioma do plugin (um só para todas as teclas): "pt" ou "en".
 * Preferência "auto" segue o idioma do Ulanzi Studio (ex.: "pt-PT", "pt-BR" -> pt; o resto -> en).
 */

let lang = "pt";

function resolveLang(pref, studioLang) {
  if (pref === "pt" || pref === "en") return pref;
  return /^pt/i.test(String(studioLang || "")) ? "pt" : "en";
}

function setLang(next) {
  lang = next === "en" ? "en" : "pt";
  return lang;
}

const getLang = () => lang;
const L = (pt, en) => (lang === "en" ? en : pt);

module.exports = { resolveLang, setLang, getLang, L };
