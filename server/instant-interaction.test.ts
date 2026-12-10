import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const projectRoot = resolve(import.meta.dirname, "..");
const homeSource = readFileSync(
  resolve(projectRoot, "client/src/pages/Home.tsx"),
  "utf8",
);
const globalStyles = readFileSync(
  resolve(projectRoot, "client/src/index.css"),
  "utf8",
);

describe("instant interaction contract", () => {
  it("does not wait before refreshing data after password changes", () => {
    expect(homeSource).not.toContain("setTimeout(resolve => setTimeout(resolve, 500)");
    expect(homeSource).not.toContain("setTimeout(resolve => setTimeout(resolve, 500));");
  });

  it("uses direct WhatsApp Web navigation on desktop", () => {
    expect(homeSource).toContain('window.open(webUrl, "_blank", "noopener,noreferrer")');
    expect(homeSource).not.toContain("const timeout = setTimeout(()");
  });

  it("makes interactive transitions and state entrance animations immediate", () => {
    expect(globalStyles).toContain("transition-duration: 0.001s !important");
    expect(globalStyles).toContain("min-height: 44px");
    expect(homeSource).toContain(".modal-enter {\n          animation: none;");
    expect(homeSource).toContain("animation: none;\n        }\n      `}</style>");
  });

  it("uses item-level guards for destructive actions and permission toggles", () => {
    expect(homeSource).not.toContain("if (deleteMemberMutation.isPending) return");
    expect(homeSource).not.toContain("if (!selectedEventId || deleteEventMutation.isPending) return");
    expect(homeSource).toContain("deleteMemberInFlightRef.current.has(memberId)");
    expect(homeSource).toContain("deleteEventInFlightRef.current.has(eventId)");
    expect(homeSource).toContain("permissionPendingKey.has(`${role}:${key}`)");
    expect(homeSource).not.toContain("pending || setPermissionMutation.isPending");
  });

  it("keeps workspace controls scoped to an action key", () => {
    expect(homeSource).toContain('workspacePendingKeys.has("create")');
    expect(homeSource).toContain("workspacePendingKeys.has(`rename:${selectedManagementBandId ?? \"none\"}`)");
    expect(homeSource).toContain("workspacePendingKeys.has(`membership:${managementMembershipBandId}:${membership.userId}`)");
    expect(homeSource).not.toContain("disabled={createWorkspaceMutation.isPending}");
    expect(homeSource).not.toContain("disabled={deleteWorkspaceMutation.isPending}");
    expect(homeSource).not.toContain("disabled={setMembershipMutation.isPending}");
  });

  it("uses the photo/file picker for registration avatars instead of camera capture", () => {
    expect(homeSource).toContain('accept="image/jpeg,image/png,image/webp,image/gif"');
    expect(homeSource).not.toContain('capture="environment"');
    expect(homeSource).not.toContain('capture="user"');
  });
});
