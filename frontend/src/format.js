const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * "Mar 10, 2025". A calendar day ('YYYY-MM-DD', e.g. review_date) is parsed by JS as UTC
 * midnight, so it is formatted in UTC too; otherwise readers west of UTC saw the previous
 * day. Timestamps (created_at, updated_at…) are shown in the reader's own time zone.
 */
export function formatDate(value, locale = "en-US") {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(typeof value === "string" && DATE_ONLY.test(value)
      ? { timeZone: "UTC" }
      : {}),
  });
}
