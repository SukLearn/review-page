import test from "node:test";
import assert from "node:assert/strict";
import { parseMaxUploadMb, parseTrustProxy } from "../src/config.js";
import { describeError } from "../src/middleware.js";
import { containsPattern, httpError } from "../src/utils.js";

test("TRUST_PROXY parsing keeps the original default of one hop", () => {
  assert.equal(parseTrustProxy(undefined), 1);
  assert.equal(parseTrustProxy(""), 1);
  assert.equal(parseTrustProxy("2"), 2);
  assert.equal(parseTrustProxy("true"), true);
  assert.equal(parseTrustProxy("false"), false);
  assert.equal(parseTrustProxy("loopback, 10.0.0.0/8"), "loopback, 10.0.0.0/8");
});

test("upload cap is clamped to 1-100 MB with a default of 15", () => {
  assert.equal(parseMaxUploadMb(undefined), 15);
  assert.equal(parseMaxUploadMb("30"), 30);
  assert.equal(parseMaxUploadMb("0.2"), 1);
  assert.equal(parseMaxUploadMb("500"), 100);
  assert.equal(parseMaxUploadMb("abc"), 15);
});

test("search patterns treat %, _ and \\ literally", () => {
  assert.equal(containsPattern("  coffee "), "%coffee%");
  assert.equal(containsPattern("100%"), "%100\\%%");
  assert.equal(containsPattern("a_b"), "%a\\_b%");
  assert.equal(containsPattern("c:\\x"), "%c:\\\\x%");
  assert.equal(containsPattern("abcdef", 3), "%abc%");
});

test("errors map to safe client messages", () => {
  assert.deepEqual(describeError(httpError(404, "Review not found.")), {
    status: 404,
    message: "Review not found.",
  });
  // Trigger messages are written for users and are passed through as 400.
  assert.deepEqual(
    describeError({ code: "P0001", message: "Circular category relationship" }),
    { status: 400, message: "Circular category relationship" },
  );
  // Constraint errors no longer leak table/constraint names.
  const duplicate = describeError({
    code: "23505",
    message:
      'duplicate key value violates unique constraint "categories_parent_id_slug_key"',
  });
  assert.equal(duplicate.status, 409);
  assert.doesNotMatch(duplicate.message, /constraint|categories_/);
  assert.equal(describeError({ code: "23514", message: "x" }).status, 400);
  assert.equal(
    describeError({ code: "LIMIT_FILE_SIZE", name: "MulterError" }).status,
    413,
  );
  const crash = describeError(new Error("connection refused at 10.0.0.5"));
  assert.deepEqual(crash, {
    status: 500,
    message: "An unexpected error occurred.",
  });
});
