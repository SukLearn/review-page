import sanitizeHtml from "sanitize-html";
export const httpError = (status, message) =>
  Object.assign(new Error(message), { status });
export const slugify = (value) => {
  const original = String(value || "");
  return (
    original
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 120) ||
    `item-${Buffer.from(original).toString("hex").slice(0, 80)}`
  );
};
export const uuid = (value) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value || ""),
  );
export const rich = (value) =>
  sanitizeHtml(String(value || ""), {
    allowedTags: [
      "p",
      "br",
      "h2",
      "h3",
      "strong",
      "em",
      "ul",
      "ol",
      "li",
      "a",
      "blockquote",
    ],
    allowedAttributes: { a: ["href", "target", "rel"] },
    allowedSchemes: ["http", "https", "mailto"],
    transformTags: {
      a: (tag, attrs) => ({
        tagName: "a",
        attribs: {
          href: attrs.href || "#",
          target: "_blank",
          rel: "noopener noreferrer",
        },
      }),
    },
  }).slice(0, 60000);
export const hasMeaningfulRichText = (value) =>
  String(value || "")
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:nbsp|#160|#xA0);/gi, " ")
    .trim().length > 0;
export const hasValidRatingPrecision = (value) =>
  value === "" ||
  value === null ||
  value === undefined ||
  /^\d+(?:\.\d)?$/.test(String(value));
export const cleanText = (value, max = 500) =>
  String(value ?? "")
    .trim()
    .slice(0, max);
export const score = (value) =>
  value === "" || value === null || value === undefined
    ? null
    : Number.isFinite(Number(value)) &&
        Number(value) >= 0 &&
        Number(value) <= 10
      ? Math.round(Number(value) * 10) / 10
      : NaN;
export function assert(condition, message, status = 400) {
  if (!condition) throw httpError(status, message);
}
