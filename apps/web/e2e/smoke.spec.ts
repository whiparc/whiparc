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

// The Arena API as these tests see it. A test that needs another answer routes
// that address again, and the later route wins.
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "*",
};

const LIVE = [
  { slug: "the-vpc-that-cried-wolf", num: 1, title: "The VPC That Cried Wolf", points: 100 },
  { slug: "who-deleted-the-bucket", num: 2, title: "Who Deleted the Bucket?", points: 100 },
  { slug: "the-pipeline-is-on-fire", num: 7, title: "The Pipeline Is On Fire", points: 500 },
].map((c) => ({ ...c, category: "IAC", difficulty: "EASY", hosted_free: true }));

const CHECKS = [
  { id: "sg", label: "SSH is not open to the world", kind: "policy" },
  { id: "up", label: "The server comes up", kind: "live" },
];

function consoleData() {
  return {
    attempt: {
      id: "att_smoke",
      status: "active",
      canvas: { nodes: [{ id: "aws_vpc-1", position: { x: 0, y: 40 }, data: { label: "VPC", parameters: { vpcName: "app_vpc" } } }], edges: [] },
      canvas_version: 1,
      validates: 0,
      runs: 0,
    },
    case: { ...LIVE[2], scenario: "Deploys started failing overnight.", criteria: [], incident_log: [] },
    closed: false,
    rules: { locked_nodes: [], allowed_node_types: ["aws_vpc", "aws_subnet"] },
    checks: CHECKS,
    last_result: null,
    hints: { costs: [0, 0, 0], taken: [] },
    terraform: 'resource "aws_vpc" "app_vpc" {}',
  };
}

test.beforeEach(async ({ page }) => {
  const answer = (pattern: string, json: unknown) => page.route(pattern, (route) => route.fulfill({ json, headers: CORS }));
  await answer("**/api/arena/cases", { cases: LIVE, daily: { slug: LIVE[0].slug, bonus: 50, resets_at: new Date(Date.now() + 3_600_000).toISOString() } });
  await answer("**/api/arena/me/points", {
    entries: [{ at: "2026-12-20T10:00:00Z", kind: "solve", points: 100, case: { slug: LIVE[0].slug, num: 1, title: LIVE[0].title } }],
  });
  await answer("**/api/arena/leaderboard?*", { scope: "season", season: "s1", rows: [{ rank: 1, handle: "elenaops", streak: 4, solved: 3, points: 700 }], players: 1 });
});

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
    streak: { current: 12, best: 21, week: [true, true, false, false, false, false, false], today: false, next_milestone: 14, bonus: 100, ends_at: "2026-12-23T00:00:00Z" },
    activity: [],
    badges: [],
    plan: "free",
    hosted: { minutes_left: 120, minutes_cap: 120, resets_at: "2026-12-28T00:00:00Z" },
    daily: { slug: LIVE[0].slug, num: 1, title: LIVE[0].title, category: "IAC", difficulty: "EASY", points: 100, bonus: 50, done: false, resets_at: "2026-12-23T00:00:00Z" },
    progress: { solved: LIVE.slice(0, 2).map((c) => c.slug), current: LIVE[2].slug, cli: [] },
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
  await expect(page.getByRole("link", { name: /The VPC That Cried Wolf/ })).not.toBeVisible();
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
  await page.route("**/api/arena/cases/*/attempts", (route) => route.fulfill({ json: consoleData(), headers: CORS }));
  await page.goto("/arena/archive/the-pipeline-is-on-fire");
  await page.getByRole("link", { name: /Enter the console/i }).click();
  await expect(page).toHaveURL(/\/arena\/archive\/the-pipeline-is-on-fire\/console/);
  await expect(page.getByRole("button", { name: "+ Subnet" })).toBeVisible();
  await page.getByRole("tab", { name: "Validation output" }).click();
  await expect(page.getByText("Only a passing Run closes the case")).toBeVisible();
});

test("console saves a change, Validate shows each check, then a Run closes the case", async ({ page }) => {
  await seedSession(page);
  await page.route("**/api/arena/cases/*/attempts", (route) => route.fulfill({ json: consoleData(), headers: CORS }));
  let saved = 0;
  await page.route("**/api/arena/attempts/att_smoke/canvas", (route) => {
    saved += 1;
    return route.fulfill({ json: { canvas_version: 2, terraform: "" }, headers: CORS });
  });
  const results = [{ ...CHECKS[0], status: "pass" }, { ...CHECKS[1], status: "pending" }];
  await page.route("**/api/arena/attempts/att_smoke/validate", (route) =>
    route.fulfill({ json: { result: { mode: "validate", canvas_version: 2, passed: 1, total: 2, results }, validates: 1 }, headers: CORS }),
  );
  await page.route("**/api/arena/attempts/att_smoke/run", (route) => route.fulfill({ json: { run_id: "run_smoke" }, headers: CORS }));
  await page.routeWebSocket("**/api/ws/runs/**", (ws) => {
    ws.send(JSON.stringify({ seq: 1, type: "check", data: { ...CHECKS[0], status: "pass" } }));
    ws.send(JSON.stringify({ seq: 2, type: "check", data: { ...CHECKS[1], status: "pass" } }));
    ws.send(JSON.stringify({ seq: 3, type: "result", data: { status: "passed", points_gained: 500, unlocked: null } }));
  });
  await page.goto("/arena/archive/the-pipeline-is-on-fire/console");
  await page.getByRole("button", { name: "+ Subnet" }).click();
  await page.getByRole("button", { name: "Validate" }).click();
  await expect(page.getByText("1 OF 2 PASS")).toBeVisible();
  await expect(page.getByText("ON RUN", { exact: true })).toBeVisible();
  expect(saved).toBe(1);
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("CASE CLOSED · +500 points")).toBeVisible();
});

test("a refused Run shows the server's reason and the plans", async ({ page }) => {
  await seedSession(page);
  await page.route("**/api/arena/cases/*/attempts", (route) => route.fulfill({ json: consoleData(), headers: CORS }));
  await page.route("**/api/arena/attempts/att_smoke/run", (route) =>
    route.fulfill({ status: 402, json: { error: "Your free hosted time is used up.", code: "HOSTED_TIME_USED" }, headers: CORS }),
  );
  await page.goto("/arena/archive/the-pipeline-is-on-fire/console");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const refusal = page.getByRole("alert").filter({ hasText: "hosted time" });
  await expect(refusal).toBeVisible();
  await expect(refusal.getByRole("link", { name: "Plans" })).toHaveAttribute("href", "/arena/plans");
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
  await expect(page.getByText("Case closed: The VPC That Cried Wolf")).toBeVisible();
  await expect(page.getByRole("table", { name: "Leaderboard" })).toContainText("elenaops");
  await page.getByRole("button", { name: "Change handle" }).click();
  await expect(page.getByRole("region", { name: "Player settings" })).toBeVisible();
});

test("profile shows the daily bonus earned state", async ({ page }) => {
  await seedSession(page);
  const done = me("shift_lead");
  done.daily.done = true;
  await page.route("**/api/arena/me", (route) => route.fulfill({ json: done, headers: CORS }));
  await page.goto("/arena/profile");
  await expect(page.getByText("DONE TODAY · +50 BONUS")).toBeVisible();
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
  // The first visit remembers the statuses. Then the server says 07 is closed
  // and another case is open.
  const after = me("shift_lead");
  const next = { ...LIVE[2], slug: "zero-trust-zero-downtime", num: 8, title: "Zero Trust, Zero Downtime" };
  after.progress = { solved: LIVE.map((c) => c.slug), current: next.slug, cli: [] };
  await page.route("**/api/arena/me", (route) => route.fulfill({ json: after, headers: CORS }));
  await page.route("**/api/arena/cases", (route) => route.fulfill({ json: { cases: [...LIVE, next] }, headers: CORS }));
  await page.reload();
  await expect(page.getByText(/CASE FILE NO\. 08 UNSEALED/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Replay the moment" })).toBeVisible();
});

test("signed-out case file is a preview that leads back after sign-in", async ({ page }) => {
  await page.goto("/arena/archive/the-pipeline-is-on-fire");
  await expect(page.getByRole("heading", { name: "SIGN IN TO READ THE FULL CASE FILE" })).toBeVisible();
  await expect(page.getByText("Deploys to staging started failing")).toHaveCount(0);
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

test("CLI install page: pick a computer and copy a command", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await seedSession(page);
  await page.goto("/arena/cli?os=mac");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Install the Whiparc CLI");
  await page.getByRole("button", { name: "WINDOWS" }).click();
  await expect(page.getByRole("button", { name: "WINDOWS" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Copy command: install" }).click();
  await expect(page.getByText("COPIED TO CLIPBOARD")).toBeVisible();
  // Pairing has its own screen, reached from the terminal's link.
  await expect(page.getByRole("textbox", { name: "Pairing code" })).toHaveCount(0);
});

test("CLI install page: an old code can be tried again", async ({ page }) => {
  await seedSession(page);
  await page.route("**/api/arena/cli/device?*", (route) => route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: "" } } }));
  await page.goto("/arena/cli?code=AAAA-BBBB");
  await expect(page.getByText("CODE EXPIRED", { exact: true })).toBeVisible();
});

test("the terminal's pairing link shows only the code, and one click pairs", async ({ page }) => {
  await seedSession(page);
  await page.route("**/api/arena/cli/device?*", (route) => route.fulfill({ json: { machine: "DEV-LAPTOP", os: "windows" } }));
  await page.route("**/api/arena/cli/approve", (route) => route.fulfill({ status: 204 }));
  await page.goto("/arena/cli?code=WQ7K-4M2P");
  await expect(page.getByRole("img", { name: /Pairing code WQ7K-4M2P/ })).toBeVisible();
  await expect(page.getByText("Install the Whiparc CLI")).toHaveCount(0);
  await page.getByRole("button", { name: /Yes, pair this machine/ }).click();
  await expect(page.getByText("PAIRED · DEV-LAPTOP")).toBeVisible();
});

test("CLI install page works signed out, and the pairing link asks to sign in", async ({ page }) => {
  await page.goto("/arena/cli");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Install the Whiparc CLI");
  await page.goto("/arena/cli?code=AAAA-BBBB");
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
  let joined = false;
  await page.route("**/api/arena/waitlist", (route) => {
    const already = joined;
    joined = true;
    return route.fulfill({ json: { already_joined: already }, headers: CORS });
  });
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

test("AI Arcie: a line from the server replaces the written one", async ({ page }) => {
  await seedSession(page);
  await page.route("**/api/arcie/settings", (route) =>
    route.fulfill({ json: { ai_on: true, voice_on: false, ai_available: true, voice_available: false } }),
  );
  let say: (line: string) => void = () => {};
  await page.routeWebSocket(/\/api\/ws\/me/, (socket) => {
    say = (line) => socket.send(line);
  });
  const sent: unknown[] = [];
  await page.route("**/api/arcie/events", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ status: 202 });
    say(JSON.stringify({ type: "line", kind: "open", line: "A line made just for you.", arms: "wave", face: "smile" }));
  });
  await page.goto("/arena/challenges");
  await expect(page.getByRole("status").filter({ hasText: "A line made just for you." })).toBeVisible({ timeout: 15_000 });
  expect(sent[0]).toEqual({ screen: "challenges", events: [{ kind: "open" }] });
});
