import { describe, expect, it } from "vitest";
import { hashPushEndpoint } from "./db";

describe("push endpoint dedupe", () => {
  it("creates a stable SHA-256 key for the same endpoint", () => {
    const endpoint = "https://push.example.test/subscription/device-a";
    const first = hashPushEndpoint(endpoint);
    const second = hashPushEndpoint(endpoint);

    expect(first).toBe(second);
    expect(first).toMatch(/^[a-f0-9]{64}$/);
  });

  it("creates different keys for different endpoints", () => {
    expect(hashPushEndpoint("https://push.example.test/device-a"))
      .not.toBe(hashPushEndpoint("https://push.example.test/device-b"));
  });
});
