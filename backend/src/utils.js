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
  sanitizeHtml(stripControlChars(value || ""), {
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
// C0/C1 control characters except tab, line feed and carriage return. PostgreSQL rejects NUL
// in text (it used to surface as a 500), and the others only garble logs and displays.
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;
export const stripControlChars = (value) =>
  String(value ?? "").replace(CONTROL_CHARS, "");
export const cleanText = (value, max = 500) =>
  stripControlChars(value).trim().slice(0, max);
/**
 * Display-only name of an uploaded file (files are stored under random UUIDs): no directory
 * parts, no control, zero-width or bidirectional-override characters (which can disguise
 * "photo<RLO>gnp.exe" as "photoexe.png"), at most `max` characters, extension kept.
 */
export function safeFileName(value, max = 120) {
  let name = String(value ?? "")
    .normalize("NFC")
    .split(/[\\/]/)
    .pop()
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (name.length > max) {
    const dot = name.lastIndexOf(".");
    const ext = dot > 0 && name.length - dot <= 10 ? name.slice(dot) : "";
    name = name.slice(0, max - ext.length) + ext;
  }
  return name || "image";
}
/** `%term%` pattern for ILIKE in which the user's own %, _ and \ match literally. */
export const containsPattern = (value, max) =>
  `%${cleanText(value, max).replace(/[\\%_]/g, "\\$&")}%`;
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
