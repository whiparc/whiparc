import { expect, test, type Page } from "@playwright/test";

// These tests need only the Next.js app. They cover what renders without an
// API, so a broken build, layout or auth guard fails fast.

// Arena screens need a session. There is no API here, so seed one in the
// browser and answer the profile refresh that checks it.
async function seedSession(page: Page, profileStatus = 200) {
  const user = { id: "smoke", name: "Smoke Test", email: "smoke@whiparc.test", email_verified: true };
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ status: profileStatus, json: user, headers: { "access-control-allow-origin": "*" } }),
  );
  await page.addInitScript((stored) => {
    localStorage.setItem("whiparc-auth", JSON.stringify({ state: { token: "smoke-token", user: stored }, version: 0 }));
  }, user);
}

test("home page renders the arena landing", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/Whiparc Arena/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Debug real infra.");
});

test("old arena landing path redirects to the home page", async ({ page }) => {
  await page.goto("/arena");
  await expect(page).toHaveURL((url) => url.pathname === "/");
});

test("signed-out workspace link goes through sign-in and keeps the destination", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Open the workspace" }).click();
  await expect(page.getByRole("heading", { name: "IDENTIFY OPERATOR" })).toBeVisible();
  await page.getByRole("link", { name: /CREATE ACCOUNT/ }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get("redirect") === "/dashboard");
});

// Every home page route into an Arena screen follows the same rule.
const gatedLinks = [
  ["Start free", "/arena/challenges"],
  ["Try the Top 15 free", "/arena/challenges"],
  ["SEE ALL 15", "/arena/challenges"],
  ["The Archive", "/arena/archive"],
  ["Challenges", "/arena/challenges"],
  ["Leaderboard", "/arena/profile"],
];

for (const [name, destination] of gatedLinks) {
  test(`signed-out "${name}" goes through sign-up and keeps the destination`, async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { name: "REGISTER OPERATOR" })).toBeVisible();
    await page.getByRole("link", { name: /SIGN IN/ }).click();
    await expect(page.getByRole("heading", { name: "IDENTIFY OPERATOR" })).toBeVisible();
    await expect(page).toHaveURL((url) => url.searchParams.get("redirect") === destination);
  });
}

// Typing the address is not a way around sign-in. A case file is the exception:
// it has a preview (below).
for (const path of [
  "/arena/archive",
  "/arena/archive/the-pipeline-is-on-fire/console",
  "/arena/challenges",
  "/arena/profile",
]) {
  test(`signed-out visit to ${path} goes to sign-up`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "REGISTER OPERATOR" })).toBeVisible();
    await expect(page).toHaveURL((url) => url.searchParams.get("redirect") === path);
  });
}

test("a session the API rejects does not open an arena screen", async ({ page }) => {
  await seedSession(page, 401);
  await page.goto("/arena/challenges");
  await expect(page.getByRole("heading", { name: "REGISTER OPERATOR" })).toBeVisible();
});

test("login page shows the sign-in form", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "IDENTIFY OPERATOR" })).toBeVisible();
  await expect(page.getByPlaceholder("you@company.com")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

test("login page switches to sign-up mode", async ({ page }) => {
  await page.goto("/login?mode=signup");
  await expect(page.getByRole("heading", { name: "REGISTER OPERATOR" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
});

test("dashboard redirects signed-out visitors to login", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
});

test("docs page renders", async ({ page }) => {
  await page.goto("/docs");
  await expect(page).toHaveTitle(/Whiparc/);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
});

test("arena challenges filter by category", async ({ page }) => {
  await seedSession(page);
  await page.goto("/arena/challenges");
  await page.getByRole("button", { name: "Security" }).click();
  await expect(page.getByText("Zero Trust, Zero Downtime")).toBeVisible();
  await expect(page.getByText("The VPC That Cried Wolf")).toHaveCount(0);
});

test("arena case intro opens from the archive", async ({ page }) => {
  await seedSession(page);
  await page.goto("/arena/archive");
  await page.getByRole("link", { name: /Open case/i }).click();
  await expect(page).toHaveURL(/\/arena\/archive\/the-pipeline-is-on-fire/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("The Pipeline Is On Fire");
});

test("arena console opens from the case file", async ({ page }) => {
  await seedSession(page);
  await page.goto("/arena/archive/the-pipeline-is-on-fire");
  await page.getByRole("link", { name: /Enter the console/i }).click();
  await expect(page).toHaveURL(/\/arena\/archive\/the-pipeline-is-on-fire\/console/);
  await page.getByRole("tab", { name: "Validation output" }).click();
  await expect(page.getByText("2 / 3 checks passed")).toBeVisible();
});

test("signed-out case file is a preview that leads back after sign-in", async ({ page }) => {
  await page.goto("/arena/archive/the-pipeline-is-on-fire");
  await expect(page.getByRole("heading", { name: "SIGN IN TO READ THE FULL CASE FILE" })).toBeVisible();
  await expect(page.getByText("Deploys to the staging cluster")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /SIGN IN TO ENTER THE CONSOLE/ })).toHaveAttribute(
    "href",
    "/login?redirect=%2Farena%2Farchive%2Fthe-pipeline-is-on-fire",
  );
});

test("a locked case shows that it is sealed", async ({ page }) => {
  await seedSession(page);
  await page.goto("/arena/archive/zero-trust-zero-downtime");
  await expect(page.getByRole("heading", { level: 1, name: "CASE SEALED" })).toBeVisible();
  await page.getByRole("link", { name: /OPEN CASE 07/ }).click();
  await expect(page).toHaveURL(/\/arena\/archive\/the-pipeline-is-on-fire$/);
});

test("an unknown address shows Nothing here", async ({ page }) => {
  const response = await page.goto("/projects/night-shift-vpc");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "NOTHING HERE" })).toBeVisible();
  await expect(page.locator(".ac-sub")).toContainText("/projects/night-shift-vpc");
  await expect(page.getByRole("link", { name: "HOME" })).toHaveAttribute("href", "/");
});

test("an unknown case says it is a case", async ({ page }) => {
  await page.goto("/arena/archive/no-such-case");
  await expect(page.getByRole("heading", { level: 1, name: "NOTHING HERE" })).toBeVisible();
  await expect(page.locator(".er-code")).toContainText("CASE_NOT_FOUND");
  await expect(page.getByRole("link", { name: "BROWSE CHALLENGES" })).toBeVisible();
});

test("a page that crashes shows Signal lost", async ({ page }) => {
  await seedSession(page);
  // A profile the top bar cannot draw: the verify strip renders the address,
  // and React throws on an object.
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: { id: "smoke", name: "Smoke Test", email: { broken: true }, email_verified: false },
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await page.goto("/arena/challenges");
  await expect(page.getByRole("heading", { level: 1, name: "SIGNAL LOST" })).toBeVisible();
  await expect(page.locator(".er-code")).toContainText("500");
  await expect(page.getByRole("button", { name: /TRY AGAIN/ })).toBeVisible();
});
