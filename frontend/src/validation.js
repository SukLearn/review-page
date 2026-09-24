export function hasMeaningfulRichText(html) {
  return (
    String(html || "")
      .replace(/<[^>]*>/g, "")
      .replace(/&(?:nbsp|#160|#xA0);/gi, " ")
      .trim().length > 0
  );
}

export function ratingMessage(value, label = "Rating") {
  if (value === "" || value === null || value === undefined) return "";
  const text = String(value);
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 10)
    return `${label} must be between 0 and 10.`;
  if (!/^\d+(?:\.\d)?$/.test(text))
    return `${label} can have one decimal place at most.`;
  return "";
}

export function validateReview(
  form,
  { status = "DRAFT", files = [], maxFileMb = 15, template } = {},
) {
  const errors = {};
  if (!form.categoryId)
    errors.categoryId = "Choose a category to select a review template.";
  if (!form.title?.trim()) errors.title = "Enter a review title.";
  else if (form.title.trim().length > 180)
    errors.title = "Title must be 180 characters or fewer.";
  if (status === "PUBLISHED" && !form.summary?.trim())
    errors.summary = "Add a short summary before publishing.";
  else if ((form.summary || "").length > 800)
    errors.summary = "Summary must be 800 characters or fewer.";
  if (
    form.reviewDate &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(form.reviewDate) ||
      Number.isNaN(Date.parse(form.reviewDate)) ||
      new Date(form.reviewDate).toISOString().slice(0, 10) !== form.reviewDate)
  )
    errors.reviewDate = "Use a valid review date.";
  if ((form.notes || "").length > 2000)
    errors.notes = "Private notes must be 2,000 characters or fewer.";
  if (form.overallMode === "MANUAL")
    errors.overallScore = ratingMessage(form.overallScore, "Overall rating");
  for (const rating of form.ratings || []) {
    const label =
      template?.ratings.find((item) => item.key === rating.key)?.label ||
      "Rating";
    errors[`rating.${rating.key}`] = ratingMessage(rating.score, label);
  }
  for (const [key, raw] of Object.entries(form.details || {})) {
    const value = String(raw || "").trim();
    if (!value) continue;
    if (value.length > 1000)
      errors[`detail.${key}`] = "Keep this field under 1,000 characters.";
    if (
      ["price", "pricePaid", "currentPrice", "pricePerUnit"].includes(key) &&
      !/^\d+(?:\.\d{1,2})?$/.test(value)
    )
      errors[`detail.${key}`] =
        "Enter a non-negative price with up to two decimals.";
    if (["website", "mapsUrl"].includes(key)) {
      try {
        const url = new URL(value);
        if (!["http:", "https:"].includes(url.protocol)) throw new Error();
      } catch {
        errors[`detail.${key}`] = "Enter a full http:// or https:// URL.";
      }
    }
  }
  if ((form.tags || []).filter(Boolean).length > 30)
    errors.tags = "Use no more than 30 tags.";
  else if ((form.tags || []).some((tag) => tag.length > 60))
    errors.tags = "Each tag must be 60 characters or fewer.";
  for (let i = 0; i < (form.points || []).length; i++)
    if ((form.points[i].text || "").length > 500)
      errors[`point.${i}`] = "Keep points under 500 characters.";
  for (let i = 0; i < (form.dishes || []).length; i++) {
    const dish = form.dishes[i];
    if (
      !dish.name?.trim() &&
      (dish.price ||
        dish.comment ||
        (dish.score !== "" && dish.score != null) ||
        dish.imageId)
    )
      errors[`dish.${i}.name`] = "Enter a dish name or remove this row.";
    if ((dish.name || "").length > 120)
      errors[`dish.${i}.name`] = "Dish name must be 120 characters or fewer.";
    if ((dish.price || "").length > 60)
      errors[`dish.${i}.price`] = "Price must be 60 characters or fewer.";
    if ((dish.comment || "").length > 500)
      errors[`dish.${i}.comment`] = "Comment must be 500 characters or fewer.";
    errors[`dish.${i}.score`] = ratingMessage(dish.score, "Dish rating");
  }
  if (files.length > 12)
    errors.files = "Upload no more than 12 images at once.";
  else if (
    files.some(
      (file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type),
    )
  )
    errors.files = "Use JPEG, PNG, or WebP images.";
  else if (files.some((file) => file.size > maxFileMb * 1024 * 1024))
    errors.files = `Each image must be ${maxFileMb} MB or smaller.`;
  return Object.fromEntries(
    Object.entries(errors).filter(([, message]) => message),
  );
}

export function validateSiteSettings(values) {
  const limits = {
    siteName: 80,
    siteTagline: 180,
    heroEyebrow: 80,
    heroLead: 160,
    heroHighlight: 160,
    heroDescription: 500,
  };
  const labels = {
    siteName: "Site name",
    siteTagline: "Tagline",
    heroEyebrow: "Hero label",
    heroLead: "Hero heading",
    heroHighlight: "Highlighted heading",
    heroDescription: "Hero description",
  };
  const errors = {};
  for (const [key, max] of Object.entries(limits)) {
    const value = String(values[key] || "").trim();
    if (!value) errors[key] = `${labels[key]} is required.`;
    else if (value.length > max)
      errors[key] = `${labels[key]} must be ${max} characters or fewer.`;
  }
  return errors;
}
