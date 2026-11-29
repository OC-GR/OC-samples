import { api } from "./oc.mjs";

const encode = (data) => btoa(String.fromCharCode(...new Uint8Array(data)))
  .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const decode = (data) => Uint8Array.from(atob(data.replaceAll("-", "+").replaceAll("_", "/")),
  (value) => value.charCodeAt(0));

export async function localLogin(username, password) {
  const key = await api("/api/auth/local/encryption-key");
  if (key.algorithm !== "RSA-OAEP-256+A256GCM" || !/^[a-f0-9]{64}$/.test(key.keyId)) {
    throw new Error("credentialKey");
  }
  const { subtle } = crypto;
  const publicKey = await subtle.importKey("spki", decode(key.publicKey),
    { name:"RSA-OAEP",hash:"SHA-256" }, false, ["encrypt"]);
  const secret = await subtle.generateKey({name:"AES-GCM",length:256}, true, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const nonce = encode(crypto.getRandomValues(new Uint8Array(32)));
  const bytes = new TextEncoder();
  const payload = bytes.encode(JSON.stringify({
    version:1, purpose:"LOGIN", issuedAt:new Date().toISOString(), nonce, username, password,
  }));
  const encryptedKey = await subtle.encrypt("RSA-OAEP", publicKey, await subtle.exportKey("raw", secret));
  const ciphertext = await subtle.encrypt({
    name:"AES-GCM", iv, additionalData:bytes.encode(key.keyId), tagLength:128,
  }, secret, payload);
  return api("/api/auth/local/login", {
    body:{keyId:key.keyId, encryptedKey:encode(encryptedKey), iv:encode(iv), ciphertext:encode(ciphertext)},
  });
}
