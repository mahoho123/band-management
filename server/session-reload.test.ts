import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("reload session policy", () => {
  const home = readFileSync(resolve(process.cwd(), "client/src/pages/Home.tsx"), "utf8");

  it("starts unauthenticated and clears persisted local session on boot", () => {
    expect(home).toContain("useState<CurrentUser | null>(null)");
    expect(home).toContain('sessionStorage.removeItem("bandCurrentUser")');
    expect(home).toContain('sessionStorage.removeItem("bandActiveBandId")');
    expect(home).toContain("clearLocalSessionToken();");
    expect(home).toContain("logoutLocalSessionMutation.mutateAsync()");
  });

  it("does not automatically restore a local session after remount", () => {
    expect(home).not.toContain("[Auth Restore][client/src/pages/Home.tsx]");
    expect(home).not.toContain("Restoring local session after remount");
  });
});
