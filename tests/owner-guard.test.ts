import { afterEach, describe, expect, it, vi } from "vitest";
import { assertOwnerRequest } from "@/lib/auth/owner-guard";

const request = (headers: Record<string, string>) =>
  new Request("http://localhost:3000/api/documents", { method: "POST", headers });

describe("assertOwnerRequest", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("allows same-site requests (and tools like curl that send no Origin) while developing", () => {
    expect(() => assertOwnerRequest(request({ host: "localhost:3000", origin: "http://localhost:3000" }))).not.toThrow();
    expect(() => assertOwnerRequest(request({ host: "localhost:3000" }))).not.toThrow();
  });

  it("blocks requests sent from another website (CSRF)", () => {
    expect(() =>
      assertOwnerRequest(request({ host: "localhost:3000", origin: "https://evil.example" })),
    ).toThrow(expect.objectContaining({ status: 403 }));
  });

  it("is switched off on the live site until owner login exists", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => assertOwnerRequest(request({ host: "clinic.example" }))).toThrow(
      expect.objectContaining({ status: 401 }),
    );
  });
});
