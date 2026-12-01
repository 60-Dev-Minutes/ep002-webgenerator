/**
 * Upload validation (fail closed): magic-byte sniffing, dimension limits, metadata stripping, strict SVG allowlist.
 * Archives, HTML, PDF and executables are rejected. User file names are never used as storage keys.
 */

export type ImageMime = "image/png" | "image/jpeg" | "image/webp" | "image/svg+xml";

export interface ValidatedImage {
  mime: ImageMime;
  width: number;
  height: number;
  bytes: Uint8Array;
}

export class UploadRejected extends Error {}

const be32 = (b: Uint8Array, o: number) => ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
const le24 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16);
const le32 = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;

export function sniff(b: Uint8Array): ImageMime | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return "image/webp";
  const head = new TextDecoder("utf-8", { fatal: false }).decode(b.slice(0, 512)).trimStart().toLowerCase();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "image/svg+xml";
  return null;
}

/** PNG: read IHDR; drop textual/EXIF chunks. */
function png(b: Uint8Array): ValidatedImage {
  if (String.fromCharCode(...b.slice(12, 16)) !== "IHDR") throw new UploadRejected("Malformed PNG");
  const width = be32(b, 16), height = be32(b, 20);
  const out: Uint8Array[] = [b.slice(0, 8)];
  let o = 8;
  while (o + 12 <= b.length) {
    const len = be32(b, o);
    const type = String.fromCharCode(...b.slice(o + 4, o + 8));
    const end = o + 12 + len;
    if (end > b.length) throw new UploadRejected("Malformed PNG");
    if (!["tEXt", "zTXt", "iTXt", "eXIf", "tIME"].includes(type)) out.push(b.slice(o, end));
    o = end;
    if (type === "IEND") break;
  }
  return { mime: "image/png", width, height, bytes: concat(out) };
}

/** JPEG: find SOF for dimensions; drop APP1..APP15 (EXIF/XMP/IPTC) and COM segments. */
function jpeg(b: Uint8Array): ValidatedImage {
  const out: Uint8Array[] = [b.slice(0, 2)];
  let o = 2, width = 0, height = 0;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) throw new UploadRejected("Malformed JPEG");
    const marker = b[o + 1]!;
    if (marker === 0xda) { out.push(b.slice(o)); break; } // start of scan: rest is entropy-coded data
    const len = (b[o + 2]! << 8) | b[o + 3]!;
    const end = o + 2 + len;
    if (end > b.length || len < 2) throw new UploadRejected("Malformed JPEG");
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      height = (b[o + 5]! << 8) | b[o + 6]!;
      width = (b[o + 7]! << 8) | b[o + 8]!;
    }
    const strip = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!strip) out.push(b.slice(o, end));
    o = end;
  }
  if (!width || !height) throw new UploadRejected("Could not read JPEG dimensions");
  return { mime: "image/jpeg", width, height, bytes: concat(out) };
}

/** WebP: dimensions from VP8/VP8L/VP8X; drop EXIF/XMP chunks and clear their VP8X flags. */
function webp(b: Uint8Array): ValidatedImage {
  let o = 12, width = 0, height = 0;
  const chunks: Uint8Array[] = [];
  let vp8xIndex = -1;
  while (o + 8 <= b.length) {
    const type = String.fromCharCode(...b.slice(o, o + 4));
    const len = le32(b, o + 4);
    const end = o + 8 + len + (len % 2);
    if (o + 8 + len > b.length) throw new UploadRejected("Malformed WebP");
    if (type === "VP8X") { width = le24(b, o + 12) + 1; height = le24(b, o + 15) + 1; vp8xIndex = chunks.length; }
    else if (type === "VP8 " && !width) { width = (b[o + 14]! | (b[o + 15]! << 8)) & 0x3fff; height = (b[o + 16]! | (b[o + 17]! << 8)) & 0x3fff; }
    else if (type === "VP8L" && !width) { const v = le32(b, o + 9); width = (v & 0x3fff) + 1; height = ((v >> 14) & 0x3fff) + 1; }
    if (type !== "EXIF" && type !== "XMP ") chunks.push(b.slice(o, Math.min(end, b.length)));
    o = end;
  }
  if (vp8xIndex >= 0) { const c = chunks[vp8xIndex]!; c[8] = c[8]! & ~0x0c; }
  const body = concat(chunks);
  const header = new Uint8Array(12);
  header.set([0x52, 0x49, 0x46, 0x46]);
  new DataView(header.buffer).setUint32(4, body.length + 4, true);
  header.set([0x57, 0x45, 0x42, 0x50], 8);
  if (!width || !height) throw new UploadRejected("Could not read WebP dimensions");
  return { mime: "image/webp", width, height, bytes: concat([header, body]) };
}

const SVG_ELEMENTS = new Set(["svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "defs", "lineargradient", "radialgradient", "stop", "title", "desc", "clippath", "mask", "use", "symbol", "text", "tspan"]);
const SVG_ATTRS = /^(xmlns(:xlink)?|version|id|class|viewbox|width|height|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|d|points|fill|fill-rule|fill-opacity|stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-miterlimit|stroke-dasharray|stroke-opacity|opacity|transform|offset|stop-color|stop-opacity|gradientunits|gradienttransform|clip-path|clip-rule|mask|preserveaspectratio|font-family|font-size|font-weight|text-anchor|letter-spacing|href|xlink:href|xml:space)$/;

/** Strict SVG allowlist: no scripts, event handlers, foreignObject, external references, animation or styles. */
function svg(b: Uint8Array): ValidatedImage {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(b);
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet|<style|<script|<foreignObject|<animate|<set\b|<iframe|<image\b|javascript:|data:|@import|&#|\bon[a-z]+\s*=/i.test(text)) throw new UploadRejected("SVG contains disallowed content");
  // Quote-aware tokenizer: every character must belong to a recognised tag, comment, closing tag or text.
  // Anything the scanner can't account for is rejected (fail closed).
  const TOKEN = /<\?xml[^>]*\?>|<!--[\s\S]*?-->|<\/\s*[a-zA-Z][\w:-]*\s*>|<\s*([a-zA-Z][\w:-]*)((?:\s+[\w:-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*\/?>|[^<]+/gy;
  const tags: RegExpExecArray[] = [];
  let pos = 0;
  for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
    if (m.index !== pos) break;
    pos = TOKEN.lastIndex;
    if (m[1]) tags.push(m);
  }
  if (pos !== text.length) throw new UploadRejected("SVG markup could not be parsed safely");
  for (const m of tags) {
    const name = m[1]!.toLowerCase();
    if (!SVG_ELEMENTS.has(name)) throw new UploadRejected(`SVG element <${name}> is not allowed`);
    for (const a of (m[2] ?? "").matchAll(/([\w:-]+)\s*=\s*("[^"]*"|'[^']*')/g)) {
      const attr = a[1]!.toLowerCase();
      if (!SVG_ATTRS.test(attr)) throw new UploadRejected(`SVG attribute ${attr} is not allowed`);
      const v = a[2]!.slice(1, -1).trim();
      if ((attr === "href" || attr === "xlink:href") && !v.startsWith("#")) throw new UploadRejected("SVG external references are not allowed");
      if (/url\(\s*['"]?(?!#)/i.test(v)) throw new UploadRejected("SVG external references are not allowed");
    }
  }
  const root = text.match(/<svg\b([^>]*)>/i)?.[1] ?? "";
  const vb = root.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  const w = Number(root.match(/\bwidth\s*=\s*["']([\d.]+)/i)?.[1] ?? vb?.[1] ?? 0);
  const h = Number(root.match(/\bheight\s*=\s*["']([\d.]+)/i)?.[1] ?? vb?.[2] ?? 0);
  if (!w || !h) throw new UploadRejected("SVG needs a width/height or viewBox");
  return { mime: "image/svg+xml", width: Math.round(w), height: Math.round(h), bytes: b };
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export function validateImage(bytes: Uint8Array, limits: { maxBytes: number; maxPixels: number }): ValidatedImage {
  if (bytes.length === 0) throw new UploadRejected("Empty file");
  if (bytes.length > limits.maxBytes) throw new UploadRejected(`File is larger than ${Math.round(limits.maxBytes / 1024 / 1024)} MB`);
  const mime = sniff(bytes);
  if (!mime) throw new UploadRejected("Only PNG, JPEG, WebP and SVG images are accepted");
  const img = mime === "image/png" ? png(bytes) : mime === "image/jpeg" ? jpeg(bytes) : mime === "image/webp" ? webp(bytes) : svg(bytes);
  if (img.width < 1 || img.height < 1 || img.width > 12000 || img.height > 12000 || img.width * img.height > limits.maxPixels) throw new UploadRejected("Image dimensions are out of range");
  return img;
}
