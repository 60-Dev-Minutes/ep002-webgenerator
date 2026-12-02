/**
 * Re-encodes generated JPEGs to WebP inside the Worker (jSquash: mozjpeg decoder + libwebp encoder, both WASM).
 * FLUX returns ~500 KB JPEGs; WebP at q72 is ~5× smaller, which keeps generated sites fast (Lighthouse).
 * The SIMD encoder is loaded explicitly: Workers support Wasm SIMD and can't compile Wasm from bytes at runtime.
 */
import decodeJpeg, { init as initJpegDecode } from "@jsquash/jpeg/decode.js";
import JPEG_DEC_WASM from "@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm";
import webpEncoderFactory from "@jsquash/webp/codec/enc/webp_enc_simd.js";
import WEBP_ENC_WASM from "@jsquash/webp/codec/enc/webp_enc_simd.wasm";
import { initEmscriptenModule } from "@jsquash/webp/utils.js";
import { defaultOptions as webpDefaults } from "@jsquash/webp/meta.js";

let ready: Promise<{ encode: (data: Uint8ClampedArray, w: number, h: number, o: typeof webpDefaults) => Uint8Array | null }> | null = null;

export async function jpegToWebp(jpeg: Uint8Array, quality = 72): Promise<{ bytes: Uint8Array; mime: "image/webp" }> {
  ready ??= (async () => {
    await initJpegDecode(JPEG_DEC_WASM);
    const m = await initEmscriptenModule(webpEncoderFactory, WEBP_ENC_WASM);
    if (!m) throw new Error("WebP encoder failed to initialise");
    return m;
  })();
  const encoder = await ready;
  const image = await decodeJpeg(jpeg.slice().buffer);
  const out = encoder.encode(image.data, image.width, image.height, { ...webpDefaults, quality, method: 4 });
  if (!out) throw new Error("WebP encoding failed");
  return { bytes: new Uint8Array(out), mime: "image/webp" };
}
