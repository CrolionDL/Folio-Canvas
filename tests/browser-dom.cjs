"use strict";

// Inject these host helpers in both headless suites before loading the plugin modules.
function installDomHelpers() {
  HTMLElement.prototype.createEl = function (tag, options = {}) {
    const el = this.ownerDocument.createElement(tag);
    for (const [key, value] of Object.entries(options.attr || {})) el.setAttribute(key, value);
    if (options.cls) el.className = options.cls;
    if (options.text !== undefined) el.textContent = options.text;
    if (options.type) el.type = options.type;
    if (options.placeholder) el.placeholder = options.placeholder;
    this.append(el);
    return el;
  };
  HTMLElement.prototype.createDiv = function (options) { return this.createEl("div", options); };
  HTMLElement.prototype.createSpan = function (options) { return this.createEl("span", options); };
  HTMLElement.prototype.empty = function () { this.replaceChildren(); };
  HTMLElement.prototype.addClass = function (...names) { this.classList.add(...names); };
  HTMLElement.prototype.setText = function (value) { this.textContent = value; };
}

module.exports = { installDomHelpers };
