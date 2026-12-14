import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

/** Minimal flowing-text PDF writer: headings, paragraphs, label/value rows, page breaks. */
export async function makePdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const W = 612, H = 792, M = 54;
  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;

  const ensure = (h: number) => { if (y - h < M) { page = doc.addPage([W, H]); y = H - M; } };

  function wrap(text: string, f: PDFFont, size: number, width: number) {
    const lines: string[] = [];
    for (const para of text.split("\n")) {
      let line = "";
      for (const word of para.split(/\s+/)) {
        const test = line ? `${line} ${word}` : word;
        if (f.widthOfTextAtSize(test, size) > width && line) { lines.push(line); line = word; } else line = test;
      }
      lines.push(line);
    }
    return lines;
  }

  const api = {
    doc,
    heading(text: string, size = 16) { ensure(size + 10); page.drawText(text, { x: M, y: y - size, size, font: bold }); y -= size + 10; },
    text(text: string, opts: { size?: number; bold?: boolean; color?: [number, number, number]; gap?: number } = {}) {
      const size = opts.size ?? 10, f = opts.bold ? bold : font;
      for (const line of wrap(clean(text), f, size, W - 2 * M)) {
        ensure(size + 4);
        page.drawText(line, { x: M, y: y - size, size, font: f, color: rgb(...(opts.color ?? [0.1, 0.1, 0.1])) });
        y -= size + 4;
      }
      y -= opts.gap ?? 6;
    },
    row(label: string, value: string) {
      const lines = wrap(clean(value || "—"), font, 10, W - 2 * M - 170);
      ensure(14 * lines.length + 4);
      page.drawText(clean(label), { x: M, y: y - 10, size: 9, font: bold, color: rgb(0.35, 0.35, 0.35) });
      lines.forEach((l, i) => page.drawText(l, { x: M + 170, y: y - 10 - i * 14, size: 10, font }));
      y -= 14 * lines.length + 4;
    },
    /** Text on the left, an amount lined up on the right. */
    amount(label: string, value: string, opts: { bold?: boolean } = {}) {
      const f = opts.bold ? bold : font;
      const lines = wrap(clean(label), f, 10, W - 2 * M - 110);
      ensure(14 * lines.length + 4);
      lines.forEach((l, i) => page.drawText(l, { x: M, y: y - 10 - i * 14, size: 10, font: f }));
      const v = clean(value);
      page.drawText(v, { x: W - M - f.widthOfTextAtSize(v, 10), y: y - 10, size: 10, font: f });
      y -= 14 * lines.length + 4;
    },
    signature(name: string) {
      ensure(40);
      page.drawText(clean(name), { x: M, y: y - 22, size: 20, font: italic });
      page.drawLine({ start: { x: M, y: y - 28 }, end: { x: M + 260, y: y - 28 }, thickness: 0.5 });
      y -= 40;
    },
    /** A PNG (e.g. a drawn signature), scaled to the given height. */
    async png(bytes: Uint8Array, height = 50) {
      const img = await doc.embedPng(bytes);
      const w = Math.min((img.width * height) / img.height, W - 2 * M);
      ensure(height + 8);
      page.drawImage(img, { x: M, y: y - height, width: w, height });
      y -= height + 8;
    },
    rule() { ensure(12); page.drawLine({ start: { x: M, y: y - 4 }, end: { x: W - M, y: y - 4 }, thickness: 0.5, color: rgb(0.8, 0.8, 0.8) }); y -= 14; },
    async bytes() { return doc.save(); },
  };
  return api;
}

/** Standard fonts are WinAnsi only: swap smart quotes etc. and drop anything else. */
function clean(s: string) {
  return s
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-")
    .replace(/…/g, "...").replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "");
}
