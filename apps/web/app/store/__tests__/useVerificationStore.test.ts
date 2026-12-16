import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "../useAuthStore";
import { RESEND_WAIT_SECONDS, useVerificationStore } from "../useVerificationStore";

const user = {
  id: "u1",
  name: "Operator",
  email: "operator@whiparc.test",
  plan: "FREE",
  email_verified: false,
  onboarding_dismissed: false,
  avatar_url: "",
  pending_email: "",
};

const state = () => useVerificationStore.getState();

beforeEach(() => {
  vi.useFakeTimers();
  useAuthStore.setState({ token: "session", user });
});

afterEach(() => {
  useAuthStore.setState({ token: null, user: null });
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("resending the verification link", () => {
  it("sends once, then waits a minute for every button that shares it", async () => {
    const fetch = vi.fn(async () => Response.json({ message: "sent" }));
    vi.stubGlobal("fetch", fetch);

    await state().resend();
    await state().resend();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(state().sentNotice).toContain("Verification link sent!");
    expect(state().cooldown).toBe(RESEND_WAIT_SECONDS);

    await vi.advanceTimersByTimeAsync(RESEND_WAIT_SECONDS * 1000);
    expect(state().cooldown).toBe(0);
  });

  it("shows the server's message and does not make the person wait", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Too many requests", { status: 429 })));

    await state().resend();

    expect(state().errorNotice).toBe("Too many requests");
    expect(state().cooldown).toBe(0);
    expect(state().sending).toBe(false);
  });

  it("forgets the notice and the wait when the account changes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    await state().resend();

    useAuthStore.getState().logout();

    expect(state()).toMatchObject({ sentNotice: null, errorNotice: null, cooldown: 0 });
  });
});
