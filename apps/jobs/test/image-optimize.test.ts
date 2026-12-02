import { describe, expect, it } from "vitest";
import { jpegToWebp } from "../src/image-optimize.js";

// 64×48 test-pattern JPEG (ffmpeg testsrc).
const JPEG_B64 = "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";

describe("jpegToWebp (WASM, in workerd)", () => {
  it("decodes a real JPEG and returns a WebP", async () => {
    const jpeg = Uint8Array.from(atob(JPEG_B64), (c) => c.charCodeAt(0));
    const r = await jpegToWebp(jpeg);
    expect(r.mime).toBe("image/webp");
    const head = new TextDecoder().decode(r.bytes.slice(0, 4)) + new TextDecoder().decode(r.bytes.slice(8, 12));
    expect(head).toBe("RIFFWEBP");
    expect(r.bytes.length).toBeGreaterThan(30);
  });
  it("rejects data that isn't a JPEG", async () => {
    await expect(jpegToWebp(new TextEncoder().encode("not a jpeg"))).rejects.toThrow();
  });
});
