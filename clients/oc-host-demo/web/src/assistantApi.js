import { api, connectHostSession, setDirectIdentity } from "../../shared/oc.mjs";
import { localLogin } from "../../shared/local-login.mjs";

let connection;

export function configuration() {
  return api("/demo-config");
}

export function connect(apiBasePath) {
  connection ??= (async () => {
    try {
      await connectHostSession(apiBasePath);
    } catch (error) {
      if (error.message !== "HTTP 401") throw error;
      await api("/host/session", { method: "POST" });
      await connectHostSession(apiBasePath);
    }
  })().finally(() => { connection = undefined; });
  return connection;
}

export async function assistants() {
  const result = await api("/api/v2/assistants");
  return result.assistants.filter((assistant) => assistant.enabled);
}

export async function signIn({ directMock }, username, password) {
  if (directMock) {
    setDirectIdentity(password);
    try {
      return await assistants();
    } catch (error) {
      setDirectIdentity(undefined);
      throw error;
    }
  }
  await localLogin(username, password);
  return assistants();
}
