import { createChatTransport } from "@aap/chat-ui/transport";
export { assistantPath, frames } from "@aap/chat-ui/transport";

let directIdentity;
const direct = createChatTransport({ getAccessToken: () => directIdentity });
let active = direct;

export function setDirectIdentity(value) {
  directIdentity = value;
}

export async function connectHostSession(apiBasePath) {
  const bff = createChatTransport({ mode: "bff", apiBasePath });
  await bff.connectHostSession();
  active = bff;
}

export function api(path, options) {
  if (path === "/demo-config" || path === "/host/session") {
    return fetch(path, { method: options?.method, cache: "no-store", credentials: "same-origin" }).then((response) => {
      if (!response.ok) throw new Error("HTTP " + response.status);
      if (response.status !== 204) return response.json();
    });
  }
  return active.request(path, options);
}

export const transport = { request: api, connectHostSession };
