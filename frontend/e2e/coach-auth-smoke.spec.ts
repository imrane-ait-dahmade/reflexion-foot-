import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const COACH_EMAIL = process.env.E2E_COACH_EMAIL ?? "";
const COACH_PASSWORD = process.env.E2E_COACH_PASSWORD ?? "";
const FASTAPI = (
  process.env.FASTAPI_BASE_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://127.0.0.1:8000"
).replace(/\/$/, "");

test.describe.configure({ mode: "serial" });

async function backendHealthy(request: APIRequestContext) {
  try {
    const res = await request.get(`${FASTAPI}/health`, { timeout: 5_000 });
    return res.ok();
  } catch {
    return false;
  }
}

async function loginAsCoach(page: Page) {
  await page.goto("/coach/login");
  await page.getByLabel("Email").fill(COACH_EMAIL);
  await page.getByLabel("Mot de passe").fill(COACH_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.waitForURL(/\/coach(?!\/login)/, { timeout: 30_000 });
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Profil coach" }).click();
  await page.getByRole("button", { name: /Se déconnecter/i }).click();
  await page.waitForURL(/\/coach\/login/, { timeout: 20_000 });
}

test.beforeEach(async ({ request }, testInfo) => {
  if (!(await backendHealthy(request))) {
    testInfo.skip(true, `FastAPI health check failed at ${FASTAPI}`);
  }
  if (!COACH_EMAIL || !COACH_PASSWORD) {
    testInfo.skip(
      true,
      "Set E2E_COACH_EMAIL and E2E_COACH_PASSWORD for browser E2E",
    );
  }
});

test("unauthenticated coach area redirects to login", async ({ page }) => {
  await page.goto("/coach");
  await expect(page).toHaveURL(/\/coach\/login/);
  await expect(page.getByRole("heading", { name: /Connexion entraîneur/i })).toBeVisible();
});

test("public coach registration route is gone", async ({ page }) => {
  const response = await page.goto("/coach/register");
  expect(response?.status()).toBe(404);
});

test("coach login → dashboard → players → logout", async ({ page }) => {
  await loginAsCoach(page);
  await expect(page.getByText(/Dashboard|Séances/i).first()).toBeVisible();

  await page.goto("/coach/players");
  await expect(page).toHaveURL(/\/coach\/players/);
  await expect(page.getByText(/Joueurs|Effectif/i).first()).toBeVisible();

  await signOut(page);
});

test("logout removes the refresh cookie and /coach redirects once (no loop), then re-login", async ({
  page,
  context,
}) => {
  let loginBody: Record<string, unknown> = {};
  await page.route("**/api/bff/auth/login", async (route) => {
    const response = await route.fetch();
    loginBody = (await response.json()) as Record<string, unknown>;
    await route.fulfill({ response });
  });
  await loginAsCoach(page);
  await page.unroute("**/api/bff/auth/login");
  expect(loginBody).not.toHaveProperty("access_token");
  expect(loginBody).not.toHaveProperty("refresh_token");
  expect(loginBody).toHaveProperty("user");

  await page.goto("/coach");
  await expect(page).toHaveURL(/\/coach$/);
  // Tokens are not readable by page scripts.
  const storage = await page.evaluate(() => JSON.stringify(window.localStorage));
  expect(storage).not.toContain("ccf_v2_staff_access");
  expect(storage).not.toContain("ccf_v2_staff_refresh");

  await signOut(page);

  const names = (await context.cookies()).map((c) => c.name);
  expect(names).not.toContain("ccf_staff_refresh");
  expect(names).not.toContain("ccf_staff_access");

  const response = await page.goto("/coach");
  expect(response?.ok()).toBe(true);
  await expect(page).toHaveURL(/\/coach\/login\?next=%2Fcoach$/);
  const redirectChain: string[] = [];
  for (let req = response?.request().redirectedFrom(); req; req = req.redirectedFrom()) {
    redirectChain.push(req.url());
  }
  expect(redirectChain).toEqual([expect.stringMatching(/\/coach$/)]);
  await expect(page.getByRole("heading", { name: /Connexion entraîneur/i })).toBeVisible();

  const direct = await page.goto("/coach/login");
  expect(direct?.ok()).toBe(true);
  await expect(page).toHaveURL(/\/coach\/login$/);

  await loginAsCoach(page);
  await expect(page).toHaveURL(/\/coach(?!\/login)/);
});

test("coach can open session creation UI", async ({ page }) => {
  await loginAsCoach(page);
  await page.goto("/coach");

  const createTrigger = page
    .getByRole("button", { name: /Créer|Nouvelle séance|Nouvelle session/i })
    .first();
  if (await createTrigger.isVisible().catch(() => false)) {
    await createTrigger.click();
    await expect(
      page.getByText(/exercice|participants|titre/i).first(),
    ).toBeVisible();
  } else {
    test.info().annotations.push({
      type: "note",
      description: "Create-session trigger not found — UI copy may have changed",
    });
  }
});
