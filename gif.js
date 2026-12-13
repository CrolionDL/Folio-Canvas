"use strict";

/*
 * Animated GIFs. A playing GIF is the browser's own <img>, which costs nothing. A selected GIF that
 * moves gets a small bar to pause, step frame by frame and change speed. Paused, stepped or at another
 * speed, frames come from WebCodecs' ImageDecoder and are drawn on a canvas that takes the picture's
 * place, with the same crop, fit and flip. None of this is saved: it only changes the view.
 */

const RATES = [0.5, 1, 2];
/** Browsers play a frame of 10 ms or less at 100 ms. */
const SHORT_DELAY = 100;

function frameDelay(duration) {
  const ms = Number(duration) / 1000;
  return Number.isFinite(ms) && ms > 10 ? ms : SHORT_DELAY;
}

function rateLabel(rate) {
  return `${rate === 0.5 ? "0.5" : rate}×`;
}

class GifPlayer {
  /**
   * `image` is the card's <img>; `host` holds the bar; `ui.icon(el, name)` draws an icon and
   * `ui.control(el)` keeps the board from treating presses on it as a card drag.
   */
  constructor(image, host, ui = {}) {
    this.image = image;
    this.host = host;
    this.ui = ui;
    this.decoder = null;
    this.count = 0;
    this.index = -1;
    this.rate = 1;
    this.playing = true;
    this.native = true;
    this.durations = null;
    this.seen = [];
    this.timer = 0;
    this.drawn = 0;
    this.started = performance.now();
    this.disposed = false;
    this.ready = this.load();
  }

  async load() {
    const Decoder = window.ImageDecoder;
    const source = this.image.currentSrc || this.image.src;
    if (!Decoder || !source) return false;
    try {
      const data = await (await fetch(source)).arrayBuffer();
      if (this.disposed) return false;
      const decoder = new Decoder({ data, type: "image/gif" });
      await decoder.tracks.ready;
      await decoder.completed.catch(() => {});
      if (this.disposed) {
        decoder.close();
        return false;
      }
      this.decoder = decoder;
      this.count = decoder.tracks.selectedTrack?.frameCount || 0;
      if (this.count < 2) return false;
      this.mount();
      return true;
    } catch {
      return false;
    }
  }

  mount() {
    const doc = this.image.ownerDocument;
    const canvas = doc.createElement("canvas");
    canvas.className = this.image.className;
    canvas.width = this.image.naturalWidth || 1;
    canvas.height = this.image.naturalHeight || 1;
    canvas.style.cssText = this.image.style.cssText;
    canvas.hidden = true;
    canvas.setAttribute("aria-hidden", "true");
    this.image.after(canvas);
    this.canvas = canvas;

    const bar = doc.createElement("div");
    bar.className = "folio-gif-bar";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "GIF 播放");
    const make = (label, icon, run) => {
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "folio-gif-button";
      button.setAttribute("aria-label", label);
      button.title = label;
      if (icon) this.ui.icon?.(button, icon);
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        run();
      });
      this.ui.control?.(button);
      bar.append(button);
      return button;
    };
    make("上一帧", "chevron-left", () => this.step(-1));
    this.playButton = make("暂停", "pause", () => (this.playing ? this.pause() : this.play()));
    make("下一帧", "chevron-right", () => this.step(1));
    this.counter = doc.createElement("span");
    this.counter.className = "folio-gif-count";
    bar.append(this.counter);
    this.rateButton = make("播放速度", "", () => this.setRate(RATES[(RATES.indexOf(this.rate) + 1) % RATES.length]));
    this.rateButton.classList.add("folio-gif-rate");
    this.ui.control?.(bar);
    this.host.append(bar);
    this.bar = bar;
    this.paint();
  }

  paint() {
    if (!this.bar) return;
    const label = this.playing ? "暂停" : "播放";
    this.playButton.setAttribute("aria-label", label);
    this.playButton.title = label;
    this.playButton.replaceChildren();
    this.ui.icon?.(this.playButton, this.playing ? "pause" : "play");
    this.playButton.setAttribute("aria-pressed", String(!this.playing));
    this.counter.textContent = this.index >= 0 ? `${this.index + 1} / ${this.count}` : `${this.count} 帧`;
    this.rateButton.textContent = rateLabel(this.rate);
    this.rateButton.setAttribute("aria-label", `播放速度 ${rateLabel(this.rate)}`);
    this.bar.dataset.state = this.playing ? "playing" : "paused";
  }

  showCanvas(on) {
    if (!this.canvas) return;
    this.canvas.hidden = !on;
    this.image.hidden = on;
    this.native = !on;
  }

  async decode(index) {
    const result = await this.decoder.decode({ frameIndex: index, completeFramesOnly: true });
    return result.image;
  }

  /** Draw frame `index` (the newest request wins). */
  async draw(index) {
    const ticket = ++this.drawn;
    let frame;
    try {
      frame = await this.decode(index);
    } catch {
      return;
    }
    if (this.disposed || ticket !== this.drawn) {
      frame.close();
      return;
    }
    const context = this.canvas.getContext("2d");
    context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    context.drawImage(frame, 0, 0, this.canvas.width, this.canvas.height);
    this.seen[index] = frameDelay(frame.duration);
    frame.close();
    this.index = index;
    this.showCanvas(true);
    this.paint();
  }

  /** Every frame's delay, decoding each once (for finding where the <img> was when paused). */
  async delays() {
    if (this.durations) return this.durations;
    const list = [];
    for (let i = 0; i < this.count; i += 1) {
      const frame = await this.decode(i);
      list.push(frameDelay(frame.duration));
      frame.close();
      if (this.disposed) return list;
    }
    this.durations = list;
    return list;
  }

  /** Where the <img> is in its loop, from the time it has played. */
  async nativeIndex() {
    const list = await this.delays();
    const total = list.reduce((sum, value) => sum + value, 0);
    let at = total ? (performance.now() - this.started) % total : 0;
    for (let i = 0; i < list.length; i += 1) {
      if (at < list[i]) return i;
      at -= list[i];
    }
    return 0;
  }

  async pause() {
    if (!this.decoder || this.disposed) return;
    window.clearTimeout(this.timer);
    this.playing = false;
    if (this.native) {
      // Freeze what is on screen right away; the frame number follows once known.
      const context = this.canvas.getContext("2d");
      context.clearRect(0, 0, this.canvas.width, this.canvas.height);
      try {
        context.drawImage(this.image, 0, 0, this.canvas.width, this.canvas.height);
      } catch {
        // A picture that cannot be drawn stays as it is until the frame is decoded.
      }
      this.showCanvas(true);
      this.paint();
      const index = await this.nativeIndex();
      if (!this.playing && !this.disposed && this.index < 0) await this.draw(index);
    } else this.paint();
  }

  play() {
    if (!this.decoder || this.disposed) return;
    this.playing = true;
    window.clearTimeout(this.timer);
    if (this.rate === 1 && this.index <= 0) {
      // The browser's own playback, from the start.
      this.index = -1;
      this.showCanvas(false);
      this.started = performance.now();
      this.paint();
      return;
    }
    this.paint();
    void this.tick();
  }

  async tick() {
    if (!this.playing || this.disposed) return;
    const next = (Math.max(0, this.index) + 1) % this.count;
    await this.draw(next);
    if (!this.playing || this.disposed) return;
    const delay = this.seen[next] ?? this.durations?.[next] ?? SHORT_DELAY;
    this.timer = window.setTimeout(() => this.tick(), Math.max(16, delay / this.rate));
  }

  async step(direction) {
    if (!this.decoder) return;
    if (this.playing) await this.pause();
    const from = this.index >= 0 ? this.index : await this.nativeIndex();
    await this.draw((from + direction + this.count) % this.count);
  }

  setRate(rate) {
    this.rate = rate;
    if (this.playing && !this.native) {
      window.clearTimeout(this.timer);
      void this.tick();
    } else if (this.playing && rate !== 1) {
      this.index = -1;
      void this.tick();
    }
    this.paint();
  }

  destroy() {
    this.disposed = true;
    window.clearTimeout(this.timer);
    this.decoder?.close();
    this.decoder = null;
    this.bar?.remove();
    this.canvas?.remove();
    this.image.hidden = false;
  }
}

module.exports = { GifPlayer, frameDelay };
