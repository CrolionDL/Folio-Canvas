/*
 * Animated GIFs. A playing GIF is the browser's own <img>, which costs nothing. A selected GIF that
 * moves gets a small bar to pause, step frame by frame and change speed. Paused, stepped or at another
 * speed, frames come from WebCodecs' ImageDecoder and are drawn on a canvas that takes the picture's
 * place, with the same crop, fit and flip. None of this is saved: it only changes the view.
 */

const RATES = [0.5, 1, 2];
/** Browsers play a frame of 10 ms or less at 100 ms. */
const SHORT_DELAY = 100;

/**
 * @typedef {object} GifPlayerUi
 * @property {() => Promise<ArrayBuffer>} [read]
 * @property {(element: Element, name: string) => void} [icon]
 * @property {(element: HTMLElement) => void} [control]
 */

/**
 * @param {number | null | undefined} duration Microseconds, as ImageDecoder reports them.
 * @returns {number}
 */
function frameDelay(duration) {
  const ms = Number(duration) / 1000;
  return Number.isFinite(ms) && ms > 10 ? ms : SHORT_DELAY;
}

/**
 * @param {number} rate
 * @returns {string}
 */
function rateLabel(rate) {
  return `${rate === 0.5 ? "0.5" : rate}×`;
}

class GifPlayer {
  /**
   * `image` is the card's <img>; `host` holds the bar; `ui.read()` gives the GIF's bytes from the vault;
   * `ui.icon(el, name)` draws an icon and `ui.control(el)` keeps the board from treating presses on it as a card drag.
   * @param {HTMLImageElement} image
   * @param {HTMLElement} host
   * @param {GifPlayerUi} [ui]
   */
  constructor(image, host, ui = {}) {
    this.image = image;
    this.host = host;
    this.ui = ui;
    /** @type {ImageDecoder | null} */
    this.decoder = null;
    this.count = 0;
    this.index = -1;
    this.rate = 1;
    this.playing = true;
    this.native = true;
    /** @type {number[] | null} */
    this.durations = null;
    /** @type {number[]} */
    this.seen = [];
    this.timer = 0;
    this.drawn = 0;
    this.started = performance.now();
    this.disposed = false;
    this.ready = this.load();
  }

  /** @returns {Promise<boolean>} */
  async load() {
    const Decoder = window.ImageDecoder;
    if (!Decoder || !this.ui.read) return false;
    let decoder;
    try {
      const data = await this.ui.read();
      if (this.disposed) return false;
      decoder = new Decoder({ data, type: "image/gif" });
      await Promise.all([decoder.tracks.ready, decoder.completed.catch(() => {})]);
      if (this.disposed) return false;
      this.count = decoder.tracks.selectedTrack?.frameCount || 0;
      if (this.count < 2) return false;
      this.mount();
      this.decoder = decoder;
      return true;
    } catch {
      this.bar?.remove();
      this.canvas?.remove();
      return false;
    } finally {
      if (decoder && this.decoder !== decoder) decoder.close();
    }
  }

  /** @returns {void} */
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
    /**
     * @param {string} label
     * @param {string} icon
     * @param {() => unknown} run
     * @returns {HTMLButtonElement}
     */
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

  /** @returns {void} */
  paint() {
    if (!this.bar || !this.playButton || !this.counter || !this.rateButton) return;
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

  /** @param {boolean} on @returns {void} */
  showCanvas(on) {
    if (!this.canvas) return;
    this.canvas.hidden = !on;
    this.image.hidden = on;
    this.native = !on;
  }

  /** @param {number} index @returns {Promise<VideoFrame>} */
  async decode(index) {
    if (!this.decoder) throw Error("GIF decoder closed");
    const result = await this.decoder.decode({ frameIndex: index, completeFramesOnly: true });
    return result.image;
  }

  /** Keep the original picture visible when custom playback is unavailable. */
  resumeNative() {
    this.playing = true;
    this.index = -1;
    this.rate = 1;
    this.showCanvas(false);
    this.started = performance.now();
    this.paint();
  }

  /** Draw only while this playback request is current.
   * @param {number} index @param {number} ticket @returns {Promise<boolean>}
   */
  async draw(index, ticket) {
    let frame;
    try {
      frame = await this.decode(index);
      if (this.disposed || ticket !== this.drawn) return false;
      const canvas = this.canvas;
      const context = canvas?.getContext("2d");
      if (!canvas || !context) {
        this.resumeNative();
        return false;
      }
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(frame, 0, 0, canvas.width, canvas.height);
      this.seen[index] = frameDelay(frame.duration);
    } catch {
      if (!this.disposed && ticket === this.drawn) this.resumeNative();
      return false;
    } finally {
      frame?.close();
    }
    this.index = index;
    this.showCanvas(true);
    this.paint();
    return true;
  }

  /** Every frame's delay, decoding each once (for finding where the <img> was when paused). */
  /** @returns {Promise<number[]>} */
  async delays() {
    if (this.durations) return this.durations;
    const list = [];
    for (let i = 0; i < this.count; i += 1) {
      const frame = await this.decode(i);
      try {
        list.push(frameDelay(frame.duration));
      } finally {
        frame.close();
      }
      if (this.disposed) return list;
    }
    this.durations = list;
    return list;
  }

  /** Where the <img> is in its loop, from the time it has played. */
  /** @returns {Promise<number>} */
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

  /** @returns {Promise<void>} */
  async pause() {
    if (!this.decoder || this.disposed) return;
    const ticket = ++this.drawn;
    window.clearTimeout(this.timer);
    this.playing = false;
    if (!this.native) {
      this.paint();
      return;
    }
    const canvas = this.canvas;
    try {
      const context = canvas?.getContext("2d");
      if (!canvas || !context) return this.resumeNative();
      // Freeze the current picture while the decoder locates the frame.
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(this.image, 0, 0, canvas.width, canvas.height);
      this.showCanvas(true);
    } catch {
      // Keep the picture visible until the decoded frame is available.
    }
    this.paint();
    try {
      const index = await this.nativeIndex();
      if (!this.disposed && ticket === this.drawn) await this.draw(index, ticket);
    } catch {
      if (!this.disposed && ticket === this.drawn) this.resumeNative();
    }
  }

  /** @returns {void} */
  play() {
    if (!this.decoder || this.disposed) return;
    this.drawn++;
    this.playing = true;
    window.clearTimeout(this.timer);
    if (this.rate === 1 && this.index <= 0) {
      // The browser's own playback, from the start.
      this.resumeNative();
      return;
    }
    this.paint();
    void this.tick();
  }

  /** @returns {Promise<void>} */
  async tick() {
    if (!this.playing || this.disposed) return;
    const next = (Math.max(0, this.index) + 1) % this.count;
    const ticket = ++this.drawn;
    if (!await this.draw(next, ticket) || ticket !== this.drawn || !this.playing || this.disposed) return;
    const delay = this.seen[next] ?? this.durations?.[next] ?? SHORT_DELAY;
    this.timer = window.setTimeout(() => this.tick(), Math.max(16, delay / this.rate));
  }

  /** @param {number} direction @returns {Promise<void>} */
  async step(direction) {
    if (!this.decoder || this.disposed) return;
    if (this.playing) {
      const paused = this.pause();
      const ticket = this.drawn;
      await paused;
      if (ticket !== this.drawn || this.playing || this.disposed) return;
    }
    const ticket = ++this.drawn;
    try {
      const from = this.index >= 0 ? this.index : await this.nativeIndex();
      if (!this.disposed && ticket === this.drawn) await this.draw((from + direction + this.count) % this.count, ticket);
    } catch {
      if (!this.disposed && ticket === this.drawn) this.resumeNative();
    }
  }

  /** @param {number} rate @returns {void} */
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

  /** @returns {void} */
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

export { GifPlayer, frameDelay };
