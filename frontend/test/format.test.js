import test from "node:test";
import assert from "node:assert/strict";
import { formatDate } from "../src/format.js";

// A reader west of UTC, where 'YYYY-MM-DD' parsed as UTC midnight is still the previous
// local day. Node applies a TZ change made at runtime.
process.env.TZ = "America/New_York";

test("calendar dates are shown as stored, whatever the reader's time zone", () => {
  assert.equal(formatDate("2025-03-10"), "Mar 10, 2025");
  assert.equal(formatDate("2025-01-01"), "Jan 1, 2025");
});

test("timestamps are shown in the reader's time zone", () => {
  // 02:00 UTC on Mar 10 is still Mar 9 in New York.
  assert.equal(formatDate("2025-03-10T02:00:00.000Z"), "Mar 9, 2025");
});

test("empty or invalid values render as an empty string", () => {
  assert.equal(formatDate(null), "");
  assert.equal(formatDate(""), "");
  assert.equal(formatDate("not a date"), "");
});
