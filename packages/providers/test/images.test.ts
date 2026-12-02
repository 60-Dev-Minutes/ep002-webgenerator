import { describe, expect, it } from "vitest";
import { WorkersAiImageProvider, jpegSize, FLUX_SCHNELL } from "../src/images.js";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x03, 0x00, 0x04, 0x00, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9]);
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));

describe("Workers AI image provider", () => {
  it("reads JPEG dimensions past an APP0 segment and rejects non-JPEG data", () => {
    expect(jpegSize(JPEG)).toEqual({ width: 1024, height: 768 });
    expect(jpegSize(new TextEncoder().encode("<svg/>"))).toBeNull();
  });

  it("decodes the image, sizes it and prices it from neurons (4 tiles + 8 steps ≈ US$0.001)", async () => {
    const calls: { model: string; input: Record<string, unknown> }[] = [];
    const p = new WorkersAiImageProvider({ async run(model, input) { calls.push({ model, input }); return { image: b64(JPEG) }; } });
    const r = await p.generate("A deck by the harbour");
    expect(calls[0]).toEqual({ model: FLUX_SCHNELL, input: { prompt: "A deck by the harbour", steps: 8 } });
    expect(r).toMatchObject({ mime: "image/jpeg", width: 1024, height: 768, model: FLUX_SCHNELL });
    expect(r.costMicros).toBe(Math.ceil((4 * 4.8 + 8 * 9.6) * 11));
  });

  it("fails loudly on an empty or non-JPEG response so the pipeline can fall back", async () => {
    await expect(new WorkersAiImageProvider({ async run() { return {}; } }).generate("x")).rejects.toThrow(/no image/);
    await expect(new WorkersAiImageProvider({ async run() { return { image: btoa("<svg/>") }; } }).generate("x")).rejects.toThrow(/JPEG/);
  });

  it("uses the optimised bytes when smaller, and keeps the JPEG if optimisation fails", async () => {
    const ai = { async run() { return { image: b64(JPEG) }; } };
    const small = await new WorkersAiImageProvider(ai, undefined, undefined, async () => ({ bytes: new Uint8Array([1, 2, 3]), mime: "image/webp" })).generate("x");
    expect(small).toMatchObject({ mime: "image/webp", width: 1024, height: 768 });
    const failed = await new WorkersAiImageProvider(ai, undefined, undefined, async () => { throw new Error("wasm"); }).generate("x");
    expect(failed.mime).toBe("image/jpeg");
  });
});
