import { afterEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "../useAuthStore";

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

// A /api/auth/me call that stays open until the test answers it.
function pendingMe() {
  let answer: (res: Response) => void = () => {};
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))));
  return { answer: (res: Response) => answer(res) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  useAuthStore.setState({ token: null, user: null });
});

describe("fetchMe and sign-out", () => {
  it("does not restore the user when the reply arrives after logout", async () => {
    const request = pendingMe();
    useAuthStore.setState({ token: "old-session", user });

    const done = useAuthStore.getState().fetchMe();
    useAuthStore.getState().logout();
    request.answer(Response.json(user));

    await expect(done).resolves.toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().token).toBeNull();
  });

  it("does not sign out a newer session when an older request is rejected", async () => {
    const request = pendingMe();
    useAuthStore.setState({ token: "old-session", user });

    const done = useAuthStore.getState().fetchMe();
    useAuthStore.setState({ token: "new-session", user });
    request.answer(new Response("unauthorized", { status: 401 }));

    await done;
    expect(useAuthStore.getState().token).toBe("new-session");
    expect(useAuthStore.getState().user).not.toBeNull();
  });
});
