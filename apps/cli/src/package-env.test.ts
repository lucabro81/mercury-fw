/**
 * The environment variables a package declares in its package.json
 * (`mercury.env`): read as data, checked, and refused with the package's name
 * when malformed.
 */
import { describe, expect, test } from "bun:test";
import { readPackageEnv } from "./package-env.ts";

/** A package.json-shaped object declaring `env`. */
const pkg = (env: unknown) => ({ name: "@mercury-fw/plugin-x", mercury: { env } });

describe("readPackageEnv", () => {
  test("reads a valid declaration as is, in its order", () => {
    const env = [
      { name: "X_SITE_URL", description: "the site the links point to", required: true },
      { name: "X_PORT", description: "Port of the thing", example: "4100" },
      { name: "X_LIMIT", description: "How many at most (empty: 10)", required: false },
    ];
    expect(readPackageEnv(pkg(env))).toEqual(env);
  });

  test("a package that declares nothing reads as no variables", () => {
    expect(readPackageEnv({ name: "@mercury-fw/plugin-x" })).toEqual([]);
    expect(readPackageEnv({ name: "@mercury-fw/plugin-x", mercury: { commands: {} } })).toEqual([]);
    expect(readPackageEnv(pkg([]))).toEqual([]);
  });

  test("not an array is refused, naming the package", () => {
    expect(() => readPackageEnv(pkg({ X_PORT: "Port" }))).toThrow(
      "@mercury-fw/plugin-x: invalid mercury.env: expected an array of variables",
    );
  });

  test("a variable that isn't an object is refused", () => {
    expect(() => readPackageEnv(pkg(["X_PORT"]))).toThrow("@mercury-fw/plugin-x: invalid mercury.env: variable 1: expected an object");
  });

  test("a missing or malformed name is refused", () => {
    expect(() => readPackageEnv(pkg([{ description: "Port" }]))).toThrow(
      "@mercury-fw/plugin-x: invalid mercury.env: variable 1: name must be upper-case letters, digits and underscores",
    );
    expect(() => readPackageEnv(pkg([{ name: "x_port", description: "Port" }]))).toThrow("variable x_port: name must be upper-case");
    expect(() => readPackageEnv(pkg([{ name: "1PORT", description: "Port" }]))).toThrow("variable 1PORT: name must be upper-case");
  });

  test("a missing, empty or multi-line description is refused", () => {
    for (const description of [undefined, "", "  ", "two\nlines"]) {
      expect(() => readPackageEnv(pkg([{ name: "X_PORT", description }]))).toThrow(
        "@mercury-fw/plugin-x: invalid mercury.env: variable X_PORT: description must be a non-empty line",
      );
    }
  });

  test("required that isn't a boolean is refused", () => {
    expect(() => readPackageEnv(pkg([{ name: "X_PORT", description: "Port", required: "yes" }]))).toThrow(
      "variable X_PORT: required must be true or false",
    );
  });

  test("an example that isn't a non-empty string is refused", () => {
    for (const example of [4100, ""]) {
      expect(() => readPackageEnv(pkg([{ name: "X_PORT", description: "Port", example }]))).toThrow(
        "variable X_PORT: example must be a non-empty string",
      );
    }
  });

  test("an unknown field is refused, so a typo doesn't drop what it meant", () => {
    expect(() => readPackageEnv(pkg([{ name: "X_PORT", description: "Port", requried: true }]))).toThrow(
      'variable X_PORT: unknown field "requried"',
    );
  });

  test("a name declared twice is refused", () => {
    expect(() =>
      readPackageEnv(
        pkg([
          { name: "X_PORT", description: "Port" },
          { name: "X_PORT", description: "Port again" },
        ]),
      ),
    ).toThrow("@mercury-fw/plugin-x: invalid mercury.env: X_PORT is declared twice");
  });

  test("every problem is named at once", () => {
    let message = "";
    try {
      readPackageEnv(pkg([{ name: "X_A" }, { name: "X_B", description: "B", required: 1 }]));
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain("variable X_A: description");
    expect(message).toContain("variable X_B: required");
  });
});
