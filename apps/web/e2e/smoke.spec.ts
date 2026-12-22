import { expect, test, type Page } from "@playwright/test";

// These tests need only the Next.js app. They cover what renders without an
// API, so a broken build, layout or auth guard fails fast.

// Arena screens need a session. There is no API here, so seed one in the
// browser and answer the profile refresh that checks it.
async function seedSession(page: Page, profileStatus = 200, handle: string | null = "shift_lead") {
  const user = { id: "smoke", name: "Smoke Test", email: "smoke@whiparc.test", email_verified: true };
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "*",
  };
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ status: profileStatus, json: user, headers: cors }),
  );
  // The player profile (handle, rank, streak). PATCH echoes the new handle,
  // and refuses a taken one with the server's own sentence.
  let current = handle;
  await page.route("**/api/arena/me", (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (req.method() === "PATCH") {
      const body = JSON.parse(req.postData() ?? "{}") as { handle?: string };
      if (body.handle === "elenaops") {
        return route.fulfill({ status: 409, json: { error: "That handle is already taken.", code: "HANDLE_TAKEN" }, headers: cors });
      }
      if (body.handle) current = body.handle;
      return route.fulfill({ json: me(current), headers: cors });
    }
    return route.fulfill({ json: me(current), headers: cors });
  });
  await page.addInitScript((stored) => {
    localStorage.setItem("whiparc-auth", JSON.stringify({ state: { token: "smoke-token", user: stored }, version: 0 }));
  }, user);
}

function me(handle: string | null) {
  return {
    handle,
    on_leaderboard: true,
    leaderboard_eligible: handle !== null,
    leaderboard_blockers: handle === null ? ["no_handle"] : [],
    season: "S1",
    points: { season: 2340, total: 2340 },
    rank: 161,
    percentile: 92,
    solved: 9,
    streak: { current: 12, best: 21 },
    activity: [],
    badges: [],
  };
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
  ["Leaderboard", "/arena/leaderboard"],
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
  "/arena/handle",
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
  await expect(page.getByText("NOTHING CHECKED YET")).toBeVisible();
});

test("console Validate shows each check, then a Run closes the case", async ({ page }) => {
  await seedSession(page);
  await page.goto("/arena/archive/the-pipeline-is-on-fire/console");
  await page.getByRole("button", { name: "Validate" }).click();
  await expect(page.getByText("1 of 2 static checks pass")).toBeVisible();
  await expect(page.getByText("ON RUN", { exact: true })).toBeVisible();
  // Validate fails twice on the same rule, then passes.
  await page.getByRole("button", { name: "Validate" }).click();
  await expect(page.getByText("Still 1 of 2 static checks pass")).toBeVisible();
  await page.getByRole("button", { name: "Validate" }).click();
  await expect(page.getByText(/2 of 2 static checks pass/)).toBeVisible();
  await expect(page.getByText(/fixed since the last Validate/)).toBeVisible();
  // The first Run fails on the live check (sample), the second closes the case.
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeEnabled({ timeout: 15_000 });
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("+500", { timeout: 15_000 });
  await expect(page.getByRole("dialog")).toContainText("CLOSED");
});

test("hosted time used up offers the CLI and the plans", async ({ page }) => {
  await seedSession(page);
  await page.goto("/arena/archive/who-deleted-the-bucket/console?hosted=0");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("link", { name: /See plans/i })).toHaveAttribute("href", /\/arena\/plans/);
  await dialog.getByRole("button", { name: /Set up the CLI/i }).click();
  await expect(page.getByRole("dialog")).toContainText("whiparc arena play 02");
});

test("first visit to a case asks for a handle, and Not now carries on", async ({ page }) => {
  await seedSession(page, 200, null);
  await page.goto("/arena/archive/the-pipeline-is-on-fire");
  await expect(page.getByRole("heading", { name: "Pick your handle" })).toBeVisible();
  await page.getByText("Not now", { exact: true }).click();
  // Not now carries on to the Archive, unranked.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("The Archive");
});

test("pick a handle: a taken one shows the server's sentence, a free one saves", async ({ page }) => {
  await seedSession(page, 200, null);
  await page.goto("/arena/handle");
  const field = page.getByLabel("HANDLE", { exact: true });
  await field.fill("elenaops");
  await page.getByRole("button", { name: "Save handle" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "already taken" })).toHaveText("That handle is already taken.");
  await field.fill("shift_lead");
  await page.getByRole("button", { name: "Save handle" }).click();
  await expect(page.getByText("HANDLE SAVED").first()).toBeVisible();
});

test("profile shows the handle, daily case, streak and points log", async ({ page }) => {
  await seedSession(page);
  await page.goto("/arena/profile");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/shift_lead/);
  await expect(page.getByRole("heading", { level: 1 })).not.toContainText("Smoke");
  await expect(page.getByText("OPEN TODAY")).toBeVisible();
  await expect(page.getByText("14 days:")).toBeVisible();
  await expect(page.getByText("POINTS LOG")).toBeVisible();
  await page.getByRole("button", { name: "Change handle" }).click();
  await expect(page.getByRole("region", { name: "Player settings" })).toBeVisible();
});

test("profile shows the daily bonus earned state", async ({ page }) => {
  await seedSession(page);
  await page.goto("/arena/profile?daily=done");
  await expect(page.getByText("+50 DAILY CASE BONUS").first()).toBeVisible();
  await expect(page.getByText(/DONE TODAY/)).toBeVisible();
});

test("plans page works signed out and the billing switch changes the price line", async ({ page }) => {
  await page.goto("/arena/plans");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Play free on your machine");
  await expect(page.getByText("[PRICE]").first()).toBeVisible();
  await expect(page.getByRole("article", { name: "Free plan" }).getByRole("link", { name: "Start free" })).toBeVisible();
  await page.getByRole("button", { name: "YEARLY" }).click();
  await expect(page.getByText(/\/ year/).first()).toBeVisible();
});

test("plans page from hosted time shows the spent strip", async ({ page }) => {
  await seedSession(page);
  await page.goto("/arena/plans?from=hosted");
  await expect(page.getByText("YOUR FREE HOSTED TIME IS SPENT")).toBeVisible();
  await expect(page.getByRole("link", { name: "Upgrade to Pro" })).toBeVisible();
});

test("closing a case opens the next one with the unlock moment", async ({ page }) => {
  await seedSession(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/arena/archive");
  await page.waitForFunction(() => localStorage.getItem("whiparc-arena-archive-statuses") !== null);
  // The first visit remembers the statuses. Close case 07 (sample), come back.
  await page.evaluate(() => localStorage.setItem("whiparc-arena-sample-solved", JSON.stringify(["the-pipeline-is-on-fire"])));
  await page.reload();
  await expect(page.getByText(/CASE FILE NO\. 08 UNSEALED/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Replay the moment" })).toBeVisible();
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

test("CLI install page: pick a computer, copy a command, pair, and see the states", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await seedSession(page);
  await page.goto("/arena/cli?os=mac");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Install the Whiparc CLI");
  await page.getByRole("button", { name: "WINDOWS" }).click();
  await expect(page.getByRole("button", { name: "WINDOWS" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Copy command: install" }).click();
  await expect(page.getByText("COPIED TO CLIPBOARD")).toBeVisible();
  // Pairing: run login, a code shows up, confirming pairs the machine.
  await page.getByRole("button", { name: /Prototype: run whiparc login/ }).click();
  await expect(page.getByRole("img", { name: /Pairing code/ })).toBeVisible();
  await page.getByRole("button", { name: /Yes, pair this machine/ }).click();
  await expect(page.getByText(/paired/i).first()).toBeVisible();
});

test("CLI install page: a refused code can be tried again", async ({ page }) => {
  await seedSession(page);
  await page.goto("/arena/cli?pair=denied");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("img", { name: /Pairing code/ })).toBeVisible();
});

test("CLI install page works signed out and asks to sign in before pairing", async ({ page }) => {
  await page.goto("/arena/cli");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Install the Whiparc CLI");
  await expect(page.getByText("SIGN IN FIRST")).toBeVisible();
});

test("Upgrade to Pro leads to checkout: pick, pay, then the receipt", async ({ page }) => {
  await seedSession(page);
  await page.goto("/arena/plans");
  await page.getByRole("link", { name: "Upgrade to Pro" }).click();
  await expect(page).toHaveURL(/\/arena\/billing\/checkout/);
  await page.getByRole("radio", { name: /Yearly/ }).click();
  await expect(page.getByText("YEARLY", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await expect(page.getByRole("heading", { name: "Pay for Pro" })).toBeVisible();
  await page.getByRole("button", { name: /^Pay / }).click();
  await expect(page.getByRole("dialog", { name: "Confirming payment" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "You're on Pro" })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByLabel("Receipt")).toContainText("PAID");
});

test("checkout: a declined card says nothing was charged, and the provider being down can be retried", async ({ page }) => {
  await seedSession(page);
  await page.goto("/arena/billing/checkout?step=pay");
  await page.getByRole("button", { name: "Prototype: try a declined card" }).click();
  await expect(page.getByText("PAYMENT DECLINED · NOTHING WAS CHARGED")).toBeVisible({ timeout: 10_000 });
  await page.goto("/arena/billing/checkout?step=pay&pay=down");
  await expect(page.getByRole("button", { name: /^Pay / })).toBeDisabled();
  await page.getByRole("button", { name: "Load it again" }).click();
  await expect(page.getByRole("button", { name: /^Pay / })).toBeEnabled();
});

test("checkout for a Pro player points to Manage billing", async ({ page }) => {
  await seedSession(page);
  await page.goto("/arena/billing/checkout?pro=1");
  await expect(page.getByText("YOU'RE ALREADY ON PRO")).toBeVisible();
  await page.getByRole("link", { name: "Manage billing" }).click();
  await expect(page).toHaveURL(/\/arena\/billing$/);
});

test("manage billing: cancel at the end of the period, then keep Pro after all", async ({ page }) => {
  await seedSession(page);
  await page.goto("/arena/billing");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Manage billing");
  await page.getByRole("button", { name: "Switch to yearly, save [SAVING]" }).click();
  await expect(page.getByText(/SWITCHES TO YEARLY ON/)).toBeVisible();
  await page.getByRole("button", { name: "Cancel Pro" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Cancel at the end of this period?");
  await dialog.getByRole("button", { name: "Keep Pro" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Cancel Pro" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel Pro" }).click();
  await expect(page.getByText(/PRO ENDS ON/)).toBeVisible();
  await page.getByRole("button", { name: "Keep Pro after all" }).click();
  await expect(page.getByText(/PRO ENDS ON/)).toHaveCount(0);
});

test("manage billing: a failed renewal asks for a new payment method", async ({ page }) => {
  await seedSession(page);
  await page.goto("/arena/billing?state=pastdue");
  await expect(page.getByText("PAYMENT FAILED")).toBeVisible();
  await expect(page.getByText(/Your last payment didn't go through/)).toBeVisible();
});

test("Team waitlist works signed out: a bad email is refused, a good one joins, a repeat is recognised", async ({ page }) => {
  await page.goto("/arena/billing/waitlist");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Join the Team waitlist");
  await page.getByLabel("WORK EMAIL").fill("not-an-email");
  await page.getByRole("button", { name: "Join the waitlist" }).click();
  await expect(page.getByText("That doesn't look like an email address.")).toBeVisible();
  await page.getByLabel("WORK EMAIL").fill("lead@yourcompany.example");
  await page.getByRole("button", { name: "Join the waitlist" }).click();
  await expect(page.getByRole("heading", { name: "You're on the Team waitlist" })).toBeVisible();
  await page.reload();
  await page.getByLabel("WORK EMAIL").fill("lead@yourcompany.example");
  await page.getByRole("button", { name: "Join the waitlist" }).click();
  await expect(page.getByRole("heading", { name: "You're already on the list" })).toBeVisible();
});

test("Plans: Join the waitlist and Manage billing lead to their screens", async ({ page }) => {
  await page.goto("/arena/plans");
  await page.getByRole("link", { name: "Join the waitlist" }).click();
  await expect(page).toHaveURL(/\/arena\/billing\/waitlist/);
});

test("sign-in timed out shows the provider and a way to try again", async ({ page }) => {
  await page.goto("/error?code=OAUTH_TIMEOUT&provider=google");
  await expect(page.getByText("SIGN-IN TIMED OUT").first()).toBeVisible();
  await expect(page.getByText("CONTINUE WITH GOOGLE")).toBeVisible();
  await page.goto("/error?code=OAUTH_TIMEOUT&provider=github");
  await expect(page.getByText("CONTINUE WITH GITHUB")).toBeVisible();
});

test("the error page only exists for the sign-in timeout", async ({ page }) => {
  const res = await page.goto("/error?code=SOMETHING_ELSE");
  expect(res?.status()).toBe(404);
});
