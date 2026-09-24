import test from "node:test";
import assert from "node:assert/strict";
import {
  slugify,
  score,
  rich,
  hasMeaningfulRichText,
  hasValidRatingPrecision,
} from "../src/utils.js";
test("slugs are URL safe", () => {
  assert.equal(
    slugify("Samsung Galaxy Buds 3 Pro"),
    "samsung-galaxy-buds-3-pro",
  );
  assert.equal(slugify("Crème & Coffee!"), "creme-coffee");
  assert.match(slugify("ქართული"), /^item-[a-f0-9]+$/);
});
test("ratings accept tenths within 0–10", () => {
  assert.equal(score(8.5), 8.5);
  assert.equal(score(0), 0);
  assert.equal(score(10), 10);
  assert.ok(Number.isNaN(score(11)));
  assert.ok(Number.isNaN(score(-1)));
});
test("rich text removes scripts and unsafe links", () => {
  assert.equal(
    rich("<p>Hello <strong>world</strong><script>alert(1)</script></p>"),
    "<p>Hello <strong>world</strong></p>",
  );
  assert.ok(
    !rich('<a href="javascript:alert(1)">bad</a>').includes("javascript:"),
  );
});
test("blank rich sections and overprecise ratings are rejected", () => {
  assert.equal(hasMeaningfulRichText("<p><br></p>"), false);
  assert.equal(hasMeaningfulRichText("<p>&nbsp;</p>"), false);
  assert.equal(hasMeaningfulRichText("<p>Useful insight</p>"), true);
  assert.equal(hasValidRatingPrecision("8.5"), true);
  assert.equal(hasValidRatingPrecision("8.55"), false);
});
