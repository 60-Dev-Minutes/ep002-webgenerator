declare module "*.woff2" {
  const data: ArrayBuffer;
  export default data;
}
declare module "*.woff" {
  const data: ArrayBuffer;
  export default data;
}
declare module "*.wasm" {
  const mod: WebAssembly.Module;
  export default mod;
}
