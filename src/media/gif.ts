import { t } from "../i18n/index.ts";
/*
 * Animated GIFs. A playing GIF is the browser's own <img>, which costs nothing. A selected GIF that
 * moves gets a small bar to pause, step frame by frame and change speed. Paused, stepped or at another
 * speed, frames come from WebCodecs' ImageDecoder and are drawn on a canvas that takes the picture's
 * place, with the same crop, fit and flip. None of this is saved: it only changes the view.
 */

const RATES = [0.5, 1, 2];
/** Browsers play a frame of 10 ms or less at 100 ms. */
const SHORT_DELAY = 100;

interface GifPlayerUi {
  read?: () => Promise<ArrayBuffer>;
  icon?: (element: Element, name: string) => void;
  control?: (element: HTMLElement) => void;
}

function frameDelay(duration: number | null | undefined): number {
  const ms = Number(duration) / 1000;
  return Number.isFinite(ms) && ms > 10 ? ms : SHORT_DELAY;
}

function rateLabel(rate: number): string {
  return `${rate === 0.5 ? "0.5" : rate}×`;
}

class GifPlayer {
  declare readonly image: HTMLImageElement;
  declare readonly host: HTMLElement;
  declare readonly ui: GifPlayerUi;
  declare readonly ready: Promise<boolean>;
  declare count: number;
  declare index: number;
  declare rate: number;
  declare playing: boolean;
  declare native: boolean;
  declare timer: number;
  declare drawn: number;
  declare started: number;
  declare disposed: boolean;
  declare canvas?: HTMLCanvasElement;
  declare bar?: HTMLDivElement;
  declare counter?: HTMLSpanElement;
  declare playButton?: HTMLButtonElement;
  declare rateButton?: HTMLButtonElement;
  declare decoder: ImageDecoder | null;
  declare durations: number[] | null;
  declare seen: number[];

  /**
   * `image` is the card's <img>; `host` holds the bar; `ui.read()` gives the GIF's bytes from the vault;
   * `ui.icon(el, name)` draws an icon and `ui.control(el)` keeps the board from treating presses on it as a card drag.
   */
  constructor(image: HTMLImageElement, host: HTMLElement, ui: GifPlayerUi = {}) {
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

  async load(): Promise<boolean> {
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

  mount(): void {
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
    bar.setAttribute("aria-label", t("widget.gifPlayback"));
    const make = (label: string, icon: string, run: () => unknown): HTMLButtonElement => {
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
    make(t("widget.previousFrame"), "chevron-left", () => this.step(-1));
    this.playButton = make(t("widget.pause"), "pause", () => (this.playing ? this.pause() : this.play()));
    make(t("widget.nextFrame"), "chevron-right", () => this.step(1));
    this.counter = doc.createElement("span");
    this.counter.className = "folio-gif-count";
    bar.append(this.counter);
    this.rateButton = make(t("widget.playbackSpeed"), "", () => this.setRate(RATES[(RATES.indexOf(this.rate) + 1) % RATES.length]));
    this.rateButton.classList.add("folio-gif-rate");
    this.ui.control?.(bar);
    this.host.append(bar);
    this.bar = bar;
    this.paint();
  }

  paint(): void {
    if (!this.bar || !this.playButton || !this.counter || !this.rateButton) return;
    const label = this.playing ? t("widget.pause") : t("widget.play");
    this.playButton.setAttribute("aria-label", label);
    this.playButton.title = label;
    this.playButton.replaceChildren();
    this.ui.icon?.(this.playButton, this.playing ? "pause" : "play");
    this.playButton.setAttribute("aria-pressed", String(!this.playing));
    this.counter.textContent = this.index >= 0 ? `${this.index + 1} / ${this.count}` : t("card.frameCount", { count: this.count });
    this.rateButton.textContent = rateLabel(this.rate);
    this.rateButton.setAttribute("aria-label", t("widget.speed", { speed: rateLabel(this.rate) }));
    this.bar.dataset.state = this.playing ? "playing" : "paused";
  }

  showCanvas(on: boolean): void {
    if (!this.canvas) return;
    this.canvas.hidden = !on;
    this.image.hidden = on;
    this.native = !on;
  }

  async decode(index: number): Promise<VideoFrame> {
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

  /** Draw only while this playback request is current. */
  async draw(index: number, ticket: number): Promise<boolean> {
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
  async delays(): Promise<number[]> {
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
  async nativeIndex(): Promise<number> {
    const list = await this.delays();
    const total = list.reduce((sum, value) => sum + value, 0);
    let at = total ? (performance.now() - this.started) % total : 0;
    for (let i = 0; i < list.length; i += 1) {
      if (at < list[i]) return i;
      at -= list[i];
    }
    return 0;
  }

  async pause(): Promise<void> {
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

  play(): void {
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

  async tick(): Promise<void> {
    if (!this.playing || this.disposed) return;
    const next = (Math.max(0, this.index) + 1) % this.count;
    const ticket = ++this.drawn;
    if (!await this.draw(next, ticket) || ticket !== this.drawn || !this.playing || this.disposed) return;
    const delay = this.seen[next] ?? this.durations?.[next] ?? SHORT_DELAY;
    this.timer = window.setTimeout(() => this.tick(), Math.max(16, delay / this.rate));
  }

  async step(direction: number): Promise<void> {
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

  setRate(rate: number): void {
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

  destroy(): void {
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
