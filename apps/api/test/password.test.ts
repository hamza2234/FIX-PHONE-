import { describe, expect, it } from "vitest";
import { hashPassword, passwordProblem, verifyPassword } from "../src/lib/password";

const FAST = 1_000;

describe("password hashing", () => {
  it("produces a self-describing hash and verifies it", async () => {
    const stored = await hashPassword("Str0ngPassw0rd", FAST);
    expect(stored).toMatch(/^pbkdf2\$sha256\$1000\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    expect(await verifyPassword("Str0ngPassw0rd", stored)).toBe(true);
  });

  it("rejects the wrong password", async () => {
    const stored = await hashPassword("Str0ngPassw0rd", FAST);
    expect(await verifyPassword("str0ngpassw0rd", stored)).toBe(false);
    expect(await verifyPassword("", stored)).toBe(false);
  });

  it("salts every hash independently", async () => {
    const a = await hashPassword("Str0ngPassw0rd", FAST);
    const b = await hashPassword("Str0ngPassw0rd", FAST);
    expect(a).not.toBe(b);
  });

  it("rejects malformed stored hashes without throwing", async () => {
    for (const stored of ["plain", "pbkdf2$sha256$abc$a$b", "pbkdf2$md5$1000$a$b", "x$y$z$w"]) {
      expect(await verifyPassword("Str0ngPassw0rd", stored)).toBe(false);
    }
  });
});

describe("password policy", () => {
  it("requires length, a letter and a digit", () => {
    expect(passwordProblem("short1")).toBe("password_too_short");
    expect(passwordProblem("alllettershere")).toBe("password_too_weak");
    expect(passwordProblem("1234567890123")).toBe("password_too_weak");
    expect(passwordProblem("x".repeat(257) + "1")).toBe("password_too_long");
    expect(passwordProblem("Str0ngPassw0rd")).toBeNull();
    expect(passwordProblem("كلمةمرورقوي1")).toBeNull();
  });
});
