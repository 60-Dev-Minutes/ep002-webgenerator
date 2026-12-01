# ADR-0005: Brand assets and imagery without an image-generation key

- Status: Accepted (revisit when an image provider key is available)
- Date: 2026-12-02

## Context
The spec suggests OpenAI image generation for hero imagery and logo ideas. No OpenAI key is available for EP002.

## Decision
- **Logos** are deterministic vector compositions: approved geometric marks plus the wordmark converted to outline
  paths from the bundled OFL fonts (opentype.js). These are genuine vectors with no font dependency. Characters the
  font can't draw (for example non-Latin scripts) are reported as a limitation, never silently dropped. A logo the
  customer uploads is kept byte-for-byte.
- **Raster output** (transparent PNGs, favicon ICO, social images) is rendered from the same SVGs with resvg-wasm
  inside the jobs Worker. **PDFs** (brand guide, business card proof with 3 mm bleed and crop marks) use pdf-lib,
  with headings drawn as vector paths and body text in standard fonts transliterated to WinAnsi.
- **Imagery:** customer photos when supplied, otherwise deterministic abstract illustrations in brand colours,
  labelled as illustrations.
- The `ImageProvider` contract stays open. **Real AI image generation is BLOCKED** until a key is provided.
