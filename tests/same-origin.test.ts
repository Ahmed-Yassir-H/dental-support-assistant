import { describe, expect, it } from "vitest";
import { isSameOrigin } from "@/lib/security/same-origin";

const request = (headers: Record<string, string>) => new Request("http://localhost:3000/api/x", { method: "POST", headers });

describe("isSameOrigin (CSRF check used by every changing API)", () => {
  it("allows requests from our own pages, and tools like curl that send no Origin", () => {
    expect(isSameOrigin(request({ host: "localhost:3000", origin: "http://localhost:3000" }))).toBe(true);
    expect(isSameOrigin(request({ host: "localhost:3000" }))).toBe(true);
  });

  it("blocks requests sent from another website, or with a garbled Origin", () => {
    expect(isSameOrigin(request({ host: "localhost:3000", origin: "https://evil.example" }))).toBe(false);
    expect(isSameOrigin(request({ host: "localhost:3000", origin: "not a url" }))).toBe(false);
  });
});
