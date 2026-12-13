import { expect, test } from "@playwright/test";

// These tests need only the Next.js app. They cover routes that render without
// a signed-in session, so a broken build, layout or auth guard fails fast.

test("home page renders the arena landing", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/Whiparc Arena/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Debug real infra.");
});

test("old arena landing path redirects to the home page", async ({ page }) => {
  await page.goto("/arena");
  await expect(page).toHaveURL((url) => url.pathname === "/");
});

test("Start free opens sign-up, which links to sign-in", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Start free" }).click();
  await expect(page.getByRole("heading", { name: "REGISTER OPERATOR" })).toBeVisible();
  await page.getByRole("link", { name: /SIGN IN/ }).click();
  await expect(page.getByRole("heading", { name: "IDENTIFY OPERATOR" })).toBeVisible();
});

test("signed-out workspace link goes through sign-in and keeps the destination", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Open the workspace" }).click();
  await expect(page.getByRole("heading", { name: "IDENTIFY OPERATOR" })).toBeVisible();
  await page.getByRole("link", { name: /CREATE ACCOUNT/ }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get("redirect") === "/workspace");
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
  await page.goto("/arena/challenges");
  await page.getByRole("button", { name: "Security" }).click();
  await expect(page.getByText("Zero Trust, Zero Downtime")).toBeVisible();
  await expect(page.getByText("The VPC That Cried Wolf")).toHaveCount(0);
});

test("arena case intro opens from the archive", async ({ page }) => {
  await page.goto("/arena/archive");
  await page.getByRole("link", { name: /Open case/i }).click();
  await expect(page).toHaveURL(/\/arena\/archive\/the-pipeline-is-on-fire/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("The Pipeline Is On Fire");
});

test("arena console opens from the case file", async ({ page }) => {
  await page.goto("/arena/archive/the-pipeline-is-on-fire");
  await page.getByRole("link", { name: /Enter the console/i }).click();
  await expect(page).toHaveURL(/\/arena\/archive\/the-pipeline-is-on-fire\/console/);
  await page.getByRole("tab", { name: "Validation output" }).click();
  await expect(page.getByText("2 / 3 checks passed")).toBeVisible();
});
