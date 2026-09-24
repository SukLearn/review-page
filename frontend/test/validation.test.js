import test from "node:test";
import assert from "node:assert/strict";
import {
  hasMeaningfulRichText,
  validateReview,
  validateSiteSettings,
} from "../src/validation.js";

test("empty rich editor markup does not count as content", () => {
  assert.equal(hasMeaningfulRichText("<p><br></p>"), false);
  assert.equal(hasMeaningfulRichText("<p>&nbsp;</p>"), false);
  assert.equal(hasMeaningfulRichText("<p>Helpful support</p>"), true);
});

test("review form gives specific messages before publishing", () => {
  const form = {
    categoryId: "",
    title: "",
    summary: "",
    overallMode: "MANUAL",
    overallScore: "12",
    ratings: [{ key: "value", score: "8.55" }],
    details: { website: "example.com", price: "-5" },
    tags: [],
  };
  const issues = validateReview(form, { status: "PUBLISHED" });
  assert.match(issues.categoryId, /category/i);
  assert.match(issues.title, /title/i);
  assert.match(issues.summary, /summary/i);
  assert.match(issues.overallScore, /between 0 and 10/i);
  assert.match(issues["rating.value"], /decimal place/i);
  assert.match(issues["detail.website"], /http/i);
  assert.match(issues["detail.price"], /price/i);
  assert.equal(
    validateReview(
      { ...form, categoryId: "valid", title: "Draft" },
      { status: "DRAFT" },
    ).summary,
    undefined,
  );
});

test("site settings explain missing and overly long input", () => {
  const settings = {
    siteName: "",
    siteTagline: "Tagline",
    heroEyebrow: "Label",
    heroLead: "Heading",
    heroHighlight: "Highlight",
    heroDescription: "x".repeat(501),
  };
  const issues = validateSiteSettings(settings);
  assert.match(issues.siteName, /required/i);
  assert.match(issues.heroDescription, /500 characters/i);
});
