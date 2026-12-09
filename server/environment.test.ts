import { describe, expect, it } from "vitest";
import {
  filterPublishedMembers,
  isPublishedRequest,
  membersCacheKey,
} from "./environment";

const members = [
  { id: 1, name: "馬仔" },
  { id: 2, name: "Test Member" },
  { id: 3, name: "旗標會員", is_test: true },
];

describe("Test Member environment isolation", () => {
  it("recognises the published domains, including forwarded hosts", () => {
    expect(isPublishedRequest({ hostname: "bandmanage-nisjjqwq.manus.space", headers: {} })).toBe(true);
    expect(
      isPublishedRequest({
        hostname: "preview.manus.computer",
        headers: { "x-forwarded-host": "bandmanage-nisjjqwq.manus.space" },
      }),
    ).toBe(true);
  });

  it("keeps Test Members visible in preview and local development", () => {
    expect(filterPublishedMembers(members, false)).toHaveLength(3);
    expect(filterPublishedMembers(members, true)).toEqual([{ id: 1, name: "馬仔" }]);
  });

  it("uses separate cache keys for published and preview data", () => {
    expect(membersCacheKey(true)).not.toBe(membersCacheKey(false));
  });
});
