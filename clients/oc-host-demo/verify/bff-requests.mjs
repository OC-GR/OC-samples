export const bffPath = "/oc-bff";

export async function bffWriteHeaders(page, origin) {
  const profile = await (await page.request.get(origin + bffPath + "/api/auth/me")).json();
  return {
    Origin: origin, "X-OC-Tenant": profile.tenantId, "X-OC-Host-CSRF": profile.hostCsrf,
  };
}
