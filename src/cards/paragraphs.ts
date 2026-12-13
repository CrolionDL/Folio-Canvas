/*
 * Top-level Markdown blocks of a card's text, for moving paragraphs within a card or out of it.
 * Blocks are line ranges of the source. Moving a block keeps every line byte for byte; two blocks
 * that stay next to each other keep the blank lines between them, and newly met blocks are
 * parted by one blank line.
 */

const BLANK = /^\s*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}#{1,6}(\s|$)/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}>/;
const TABLE = /^\s*\|/;
const ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:\s|$)/;
const BULLET = /^ {0,3}[-*+]\s/;
const SETEXT = /^ {0,3}(?:=+|-+)[ \t]*$/;
const MATH = /^\s*\$\$/;

interface ParagraphBlock {
  start: number; // First line of the block (inclusive).
  end: number; // Line after the block (exclusive).
}

/** The blocks of `text` as `{ start, end }` line ranges (end exclusive), blank lines left out. */
function markdownBlocks(text: string | null | undefined): ParagraphBlock[] {
  const lines = String(text ?? "").split("\n");
  const blocks: ParagraphBlock[] = [];
  let i = 0;
  const startsBlock = (line: string) => FENCE.test(line) || HEADING.test(line) || QUOTE.test(line) ||
    BULLET.test(line) || RULE.test(line) || MATH.test(line);
  while (i < lines.length) {
    const line = lines[i];
    if (BLANK.test(line)) {
      i += 1;
      continue;
    }
    const start = i;
    const fence = line.match(FENCE);
    if (fence) {
      const mark = fence[1][0];
      const size = fence[1].length;
      i += 1;
      while (i < lines.length) {
        const close = lines[i].match(/^ {0,3}(`{3,}|~{3,})\s*$/);
        i += 1;
        if (close && close[1][0] === mark && close[1].length >= size) break;
      }
    } else if (MATH.test(line) && !/^\s*\$\$.*\S.*\$\$\s*$/.test(line)) {
      i += 1;
      while (i < lines.length && !lines[i].includes("$$")) i += 1;
      i = Math.min(lines.length, i + 1);
    } else if (HEADING.test(line) || RULE.test(line)) {
      i += 1;
    } else if (QUOTE.test(line)) {
      while (i < lines.length && QUOTE.test(lines[i])) i += 1;
    } else if (TABLE.test(line)) {
      while (i < lines.length && TABLE.test(lines[i])) i += 1;
    } else if (ITEM.test(line)) {
      i += 1;
      while (i < lines.length) {
        const next = lines[i];
        if (BLANK.test(next)) {
          let j = i;
          while (j < lines.length && BLANK.test(lines[j])) j += 1;
          // A loose list goes on past blank lines to its next item or indented continuation.
          if (j < lines.length && (ITEM.test(lines[j]) || /^\s{2,}\S/.test(lines[j]))) i = j;
          else break;
        } else if (ITEM.test(next) || /^\s/.test(next) || !(startsBlock(next) || TABLE.test(next))) {
          i += 1;
        } else break;
      }
    } else {
      i += 1;
      while (i < lines.length && !BLANK.test(lines[i])) {
        if (SETEXT.test(lines[i])) {
          i += 1;
          break;
        }
        if (startsBlock(lines[i])) break;
        i += 1;
      }
    }
    blocks.push({ start, end: i });
  }
  return blocks;
}

/** Splits text into the lines before, of and between its blocks. */
function segments(text: string | null | undefined): { head: string[], tail: string[], parts: string[][], gaps: string[][] } | null {
  const lines = String(text ?? "").split("\n");
  const blocks = markdownBlocks(text);
  if (!blocks.length) return null;
  const parts = blocks.map((b) => lines.slice(b.start, b.end));
  const gaps = blocks.slice(1).map((b, i) => lines.slice(blocks[i].end, b.start));
  return {
    head: lines.slice(0, blocks[0].start),
    tail: lines.slice((blocks.at(-1) as typeof blocks[number]).end),
    parts,
    gaps,
  };
}

function join({ head, tail, parts, gaps }: { head: string[], tail: string[], parts: string[][], gaps: string[][] }) {
  const lines = [...head];
  parts.forEach((part, i) => {
    if (i > 0) lines.push(...(gaps[i - 1] ?? [""]));
    lines.push(...part);
  });
  lines.push(...tail);
  return lines.join("\n");
}

/**
 * Moves block `from` so it lands before the block now at `to` (0 … count; count is the end).
 * Returns the text unchanged when the block would stay where it is.
 */
function moveBlock(text: string | null | undefined, from: number, to: number): string {
  const s = segments(text);
  if (!s || from < 0 || from >= s.parts.length) return String(text ?? "");
  const target = Math.max(0, Math.min(s.parts.length, to));
  if (target === from || target === from + 1) return String(text ?? "");
  const order = s.parts.map((_, i) => i);
  order.splice(from, 1);
  order.splice(target > from ? target - 1 : target, 0, from);
  // A pair that was already adjacent keeps its gap; a new pair gets one blank line.
  const gaps = order.slice(1).map((b, i) => (b === order[i] + 1 ? s.gaps[order[i]] : [""]));
  return join({ head: s.head, tail: s.tail, parts: order.map((i) => s.parts[i]), gaps });
}

/** Block `index` as text, and the source without it (with one of its blank-line gaps). */
function takeBlock(text: string | null | undefined, index: number): { block: string, rest: string } | null {
  const s = segments(text);
  if (!s || index < 0 || index >= s.parts.length) return null;
  const [part] = s.parts.splice(index, 1);
  // The gap after the block goes with it; the last block takes the gap before it. Blocks that
  // touched the taken one stay apart by at least a blank line.
  if (index < s.gaps.length) s.gaps.splice(index, 1);
  else if (index > 0) s.gaps.splice(index - 1, 1);
  if (index > 0 && index <= s.gaps.length && !s.gaps[index - 1].length) s.gaps[index - 1] = [""];
  return { block: part.join("\n"), rest: s.parts.length ? join(s) : "" };
}

export { markdownBlocks, moveBlock, takeBlock };
