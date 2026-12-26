"use strict";

// Inject these host helpers in both headless suites before loading the plugin modules.
function installDomHelpers() {
  const buildEl = (doc, tag, options = {}) => {
    const el = doc.createElement(tag);
    for (const [key, value] of Object.entries(options.attr || {})) el.setAttribute(key, value);
    if (options.cls) el.className = options.cls;
    if (options.text !== undefined) el.textContent = options.text;
    // As in Obsidian: `type` reaches inputs only; a button takes it through `attr`.
    if (options.type && el instanceof HTMLInputElement) el.type = options.type;
    if (options.placeholder) el.placeholder = options.placeholder;
    return el;
  };
  Node.prototype.createEl = function (tag, options = {}) {
    const el = buildEl(this.ownerDocument, tag, options);
    this.append(el);
    return el;
  };
  Node.prototype.createDiv = function (options) { return this.createEl("div", options); };
  Node.prototype.createSpan = function (options) { return this.createEl("span", options); };
  window.createEl = (tag, options = {}) => buildEl(document, tag, options);
  window.createDiv = (options) => window.createEl("div", options);
  window.createSpan = (options) => window.createEl("span", options);
  HTMLElement.prototype.empty = function () { this.replaceChildren(); };
  HTMLElement.prototype.addClass = function (...names) { this.classList.add(...names); };
  HTMLElement.prototype.setText = function (value) { this.textContent = value; };
}

module.exports = { installDomHelpers };
