/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS entry point for the external QA runtime. */
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const runtime = process.env.MATCHPREDICT_QA_RUNTIME || path.join(process.env.LOCALAPPDATA, "MatchPredict-Browser-QA");
const { chromium, devices } = require(path.join(runtime, "node_modules/playwright"));
const baseURL = process.env.MATCHPREDICT_QA_URL || "http://127.0.0.1:3101";
const userId = "11111111-1111-4111-8111-111111111111";
const deviceId = "22222222-2222-4222-8222-222222222222";
const categoryLabels = ["Lembretes de palpites", "Pagamentos e participação", "Resultados dos meus palpites"];
const accountLabel = "Permitir notificações na minha conta";
const defaultCategories = { predictions: true, participation: true, results: true };
const emptyPreferences = { enabled: false, predictions: false, participation: false, results: false };

async function openProfile(browser, { permission = "default", supported = true, ios = false, width = 1280, setup } = {}) {
  const mobile = width < 640;
  const contextOptions = mobile
    ? { ...devices["Pixel 7"], viewport: { width, height: 800 } }
    : { viewport: { width, height: 900 } };
  const context = await browser.newContext(ios ? devices["iPhone 13"] : contextOptions);
  await context.addCookies([{ name: "matchpredict_token", value: "mock-token", url: baseURL }]);
  await context.addInitScript(({ permission, supported }) => {
    localStorage.setItem("matchpredict_token", "mock-token");
    let currentPermission = permission;
    let currentSubscription = null;
    window.qaDevice = { prompts: 0, unsubscribes: 0, registrations: 0 };
    if (!supported) {
      delete window.PushManager;
      return;
    }
    Object.defineProperty(Notification, "permission", { get: () => currentPermission });
    const subscription = {
      endpoint: "https://fcm.googleapis.com/fcm/send/mock",
      toJSON: () => ({ endpoint: subscription.endpoint, keys: { p256dh: "mock-key", auth: "mock-auth" } }),
      unsubscribe: async () => { window.qaDevice.unsubscribes++; currentSubscription = null; return true; },
    };
    const registration = {
      active: { postMessage: (_message, [port]) => port.postMessage(true) },
      pushManager: {
        getSubscription: async () => currentSubscription,
        subscribe: async () => {
          window.qaDevice.prompts++;
          currentPermission = "granted";
          currentSubscription = subscription;
          return subscription;
        },
      },
    };
    Object.defineProperty(navigator, "serviceWorker", { value: {
      register: async () => { window.qaDevice.registrations++; return registration; },
      ready: Promise.resolve(registration),
      getRegistration: async () => registration,
    } });
  }, { permission, supported });
  const page = await context.newPage();
  const calls = [];
  const preferenceUpdates = [];
  let preferences = setup?.preferences;
  const reply = (route, json, status = 200) => route.fulfill({
    status, json, headers: { "Access-Control-Allow-Origin": baseURL, "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS" },
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const endpoint = new URL(request.url()).pathname.split("/api/v1/")[1];
    const method = request.method();
    if (method === "OPTIONS") return reply(route, {});
    calls.push(`${method} ${endpoint}`);
    if (endpoint === "users/me") return reply(route, { id: userId, name: "Pessoa de teste", email: "qa@example.test", role: "USER" });
    if (endpoint === "notifications/public-key") return reply(route, { publicKey: "AQID" });
    if (endpoint === "notifications/preferences") {
      if (setup?.error) {
        if (setup.release) await setup.release;
        return reply(route, {}, 503);
      }
      if (method === "PATCH") {
        const update = request.postDataJSON();
        preferenceUpdates.push(update);
        const initial = update.enabled === undefined ? emptyPreferences : defaultCategories;
        preferences = { ...(preferences ?? initial), ...update };
      }
      return reply(route, preferences ?? emptyPreferences);
    }
    if (endpoint === "notifications/subscriptions" && method === "POST") {
      assert.equal(request.headers().authorization, "Bearer mock-token");
      assert.equal(request.postDataJSON().userId, undefined);
      if (setup?.subscriptionRelease) await setup.subscriptionRelease;
      if (setup?.subscriptionError) return reply(route, {}, 409);
      preferences = { ...(preferences ?? defaultCategories), enabled: true };
      return reply(route, { id: deviceId });
    }
    if (endpoint === `notifications/subscriptions/${deviceId}` && method === "DELETE") return reply(route, {});
    return reply(route, {});
  });
  await page.goto(`${baseURL}/profile`);
  const settings = page.getByRole("region", { name: "Notificações" });
  await settings.waitFor();
  return { context, page, calls, settings, preferenceUpdates };
}

async function checkCategories(settings, { checked, disabled }) {
  for (const [index, name] of categoryLabels.entries()) {
    await settings.getByRole("checkbox", { name, checked: checked[index], disabled }).waitFor();
  }
}

async function checkPreferencesFlow(browser, artifacts, width) {
  const { context, page, calls, settings, preferenceUpdates } = await openProfile(browser, { width });
  const mobile = width < 640;
  const activate = settings.getByRole("button", { name: "Ativar neste dispositivo" });
  const deactivate = settings.getByRole("button", { name: "Desativar neste dispositivo" });
  const change = (label, options) => {
    const control = settings.getByText(label, { exact: true });
    return mobile ? control.tap(options) : control.click(options);
  };
  const press = (button) => mobile ? button.tap() : button.click();
  const account = (checked) => settings.getByRole("checkbox", { name: accountLabel, checked, disabled: false });
  const savedChoices = [false, true, false];
  const layout = `${width}px`;

  try {
    await settings.getByText(/Ainda não solicitada$/).waitFor();
    await settings.getByText("Este dispositivo ainda não recebe notificações.").waitFor();
    await activate.waitFor();
    await checkCategories(settings, { checked: [false, false, false], disabled: true });
    assert.equal(await page.evaluate(() => window.qaDevice.prompts), 0);
    assert.equal(await page.evaluate(() => window.qaDevice.registrations), 1);

    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    if (mobile) {
      assert.ok((await activate.boundingBox()).height >= 48);
      assert.ok((await settings.locator("fieldset label").first().boundingBox()).height >= 48);
    }

    await press(activate);
    await settings.getByText("Notificações ativadas neste dispositivo.").waitFor();
    await account(true).waitFor();
    await checkCategories(settings, { checked: [true, true, true], disabled: false });
    await change(categoryLabels[0]);
    await checkCategories(settings, { checked: [false, true, true], disabled: false });
    await change(categoryLabels[2]);
    await checkCategories(settings, { checked: savedChoices, disabled: false });

    await change(accountLabel);
    await account(false).waitFor();
    await settings.getByText(/Os avisos da conta estão pausados/).waitFor();
    await checkCategories(settings, { checked: savedChoices, disabled: true });
    await change(categoryLabels[1], { force: true });
    await checkCategories(settings, { checked: savedChoices, disabled: true });
    assert.deepEqual(preferenceUpdates, [{ predictions: false }, { results: false }, { enabled: false }]);
    await settings.screenshot({ path: path.join(artifacts, `notifications-profile-paused-${layout}.png`) });

    await change(accountLabel);
    await account(true).waitFor();
    await checkCategories(settings, { checked: savedChoices, disabled: false });
    await press(deactivate);
    await settings.getByText(/Concedida$/).waitFor();
    await activate.waitFor();
    await account(true).waitFor();
    await checkCategories(settings, { checked: savedChoices, disabled: true });
    assert.equal(await page.evaluate(() => window.qaDevice.unsubscribes), 1);
    assert.ok(calls.includes(`DELETE notifications/subscriptions/${deviceId}`));
    assert.deepEqual(preferenceUpdates, [{ predictions: false }, { results: false }, { enabled: false }, { enabled: true }]);
    await settings.screenshot({ path: path.join(artifacts, `notifications-profile-inactive-${layout}.png`) });

    await change(accountLabel);
    await account(false).waitFor();
    await press(activate);
    await settings.getByText("Notificações ativadas neste dispositivo.").waitFor();
    await account(true).waitFor();
    await checkCategories(settings, { checked: savedChoices, disabled: false });
    assert.equal(calls.filter((call) => call === "POST notifications/subscriptions").length, 2);
    await settings.screenshot({ path: path.join(artifacts, `notifications-profile-${layout}.png`) });
  } finally {
    await context.close();
  }

  const granted = await openProfile(browser, {
    permission: "granted", width, setup: { preferences: { enabled: true, ...defaultCategories } },
  });
  try {
    await granted.settings.getByText(/Concedida$/).waitFor();
    await granted.settings.getByText("Este dispositivo ainda não recebe notificações.").waitFor();
    await granted.settings.getByRole("button", { name: "Ativar neste dispositivo" }).waitFor();
    await checkCategories(granted.settings, { checked: [true, true, true], disabled: true });
    const label = granted.settings.getByText(categoryLabels[0], { exact: true });
    if (mobile) await label.tap({ force: true });
    else await label.click({ force: true });
    await checkCategories(granted.settings, { checked: [true, true, true], disabled: true });
    assert.deepEqual(granted.preferenceUpdates, []);
  } finally {
    await granted.context.close();
  }
  console.log(`ok - browser permission, activation, account pause, device deactivation and reactivation on ${layout}`);
}

async function checkLogoutDuringActivation(browser) {
  let release;
  const subscriptionRelease = new Promise((resolve) => { release = resolve; });
  const { context, page, settings } = await openProfile(browser, { setup: { subscriptionRelease } });
  try {
    const subscribe = page.waitForRequest((request) => request.method() === "POST" &&
      new URL(request.url()).pathname.endsWith("/notifications/subscriptions"));
    await settings.getByRole("button", { name: "Ativar neste dispositivo" }).click();
    await subscribe;
    await page.getByRole("button", { name: "Sair", exact: true }).first().click();
    await page.waitForURL("**/login");
    const cleanup = page.waitForRequest((request) => request.method() === "DELETE" &&
      new URL(request.url()).pathname.endsWith(`/notifications/subscriptions/${deviceId}`));
    release();
    assert.equal((await cleanup).headers().authorization, "Bearer mock-token");
    await page.waitForFunction(() => window.qaDevice.unsubscribes === 1);
    assert.equal(await page.evaluate(() => localStorage.getItem("matchpredict_push_device")), null);
    console.log("ok - logout during activation removes the abandoned device with its original session");
  } finally {
    release();
    await context.close();
  }
}

async function main() {
  const browser = await chromium.launch();
  try {
    const artifacts = path.join(runtime, "artifacts");
    fs.mkdirSync(artifacts, { recursive: true });
    for (const width of [320, 375, 768, 1280]) await checkPreferencesFlow(browser, artifacts, width);
    await checkLogoutDuringActivation(browser);

    const ios = await openProfile(browser, { ios: true });
    await ios.settings.getByText("Adicionar à Tela de Início", { exact: false }).waitFor();
    assert.equal(await ios.settings.getByRole("button", { name: "Ativar neste dispositivo" }).count(), 0);
    await ios.settings.screenshot({ path: path.join(artifacts, "notifications-profile-ios.png") });
    await ios.context.close();
    console.log("ok 2 - Home Screen guidance in an iOS tab");

    const blocked = await openProfile(browser, { permission: "denied" });
    await blocked.settings.getByText(/Bloqueada$/).waitFor();
    assert.equal(await blocked.settings.getByRole("button", { name: "Ativar neste dispositivo" }).count(), 0);
    await blocked.context.close();
    console.log("ok 3 - blocked permission");

    const unsupported = await openProfile(browser, { supported: false });
    await unsupported.settings.getByText("Este navegador não oferece suporte", { exact: false }).waitFor();
    assert.equal(await unsupported.page.evaluate(() => window.qaDevice.registrations), 0);
    await unsupported.context.close();
    console.log("ok 4 - unsupported browser");

    let release;
    const pending = new Promise((resolve) => { release = resolve; });
    const failed = await openProfile(browser, { setup: { error: true, release: pending, subscriptionError: true } });
    await failed.settings.getByText("Carregando preferências…").waitFor();
    release();
    await failed.settings.getByRole("button", { name: "Preferências indisponíveis. Tentar de novo" }).waitFor();
    await failed.settings.getByRole("button", { name: "Ativar neste dispositivo" }).click();
    await failed.settings.getByRole("alert").getByText("Não foi possível ativar", { exact: false }).waitFor();
    assert.equal(await failed.page.evaluate(() => window.qaDevice.unsubscribes), 1);
    await failed.context.close();
    console.log("ok 5 - loading, failed preferences and failed subscription");
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
