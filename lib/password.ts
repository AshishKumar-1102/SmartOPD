import Argon2, { Argon2Type } from "@phi-ag/argon2";
import wasm from "@phi-ag/argon2/argon2.wasm";

// Wrangler imports a compiled module. The offline desktop build embeds bytes.
const instance = new Argon2(new WebAssembly.Instance(
  wasm instanceof WebAssembly.Module ? wasm : new WebAssembly.Module(wasm),
));
export function timingSafeEqual(a: Uint8Array, b: Uint8Array) {
  return crypto.subtle.timingSafeEqual(a, b);
}
export async function passwordHash(password: string) {
  return instance.hash(password, {
    type: Argon2Type.Argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1,
  }).encoded;
}
export async function verifyHash(encoded: string, password: string) {
  return instance.tryVerify(encoded, password, Argon2Type.Argon2id).success;
}
