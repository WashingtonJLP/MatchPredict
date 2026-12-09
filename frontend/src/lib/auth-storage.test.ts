import assert from "node:assert/strict";
import test from "node:test";
import { clearStoredToken, getStoredToken, storeToken } from "./auth-storage.ts";

for (const protocol of ["https:", "http:"]) {
  test(`o cookie de navegação em ${protocol} contém apenas um marcador`, (context) => {
    const values = new Map<string, string>();
    const document = { cookie: "" };
    const fakeWindow = {
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
      },
      location: { protocol },
    };
    Object.defineProperty(globalThis, "window", { configurable: true, value: fakeWindow });
    Object.defineProperty(globalThis, "document", { configurable: true, value: document });
    context.after(() => {
      Reflect.deleteProperty(globalThis, "window");
      Reflect.deleteProperty(globalThis, "document");
    });

    storeToken("bearer-de-teste");
    assert.equal(getStoredToken(), "bearer-de-teste");
    assert.match(document.cookie, /^matchpredict_token=1;.*SameSite=Lax/);
    assert.equal(document.cookie.includes("bearer-de-teste"), false);
    assert.equal(document.cookie.endsWith("; Secure"), protocol === "https:");
    clearStoredToken();
    assert.equal(getStoredToken(), null);
    assert.match(document.cookie, /max-age=0/);
  });
}
