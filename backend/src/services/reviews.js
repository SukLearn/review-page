import fs from "node:fs/promises";
import path from "node:path";
import { pool, transaction } from "../db/pool.js";
import { templates } from "../templates.js";
import {
  assert,
  cleanText,
  hasMeaningfulRichText,
  hasValidRatingPrecision,
  httpError,
  rich,
  score,
  slugify,
  uuid,
} from "../utils.js";
import { categoryTrail } from "./categories.js";
const uploadDir = process.env.UPLOAD_DIR || path.resolve("uploads");
const sortMap = {
  newest: "r.published_at DESC NULLS LAST,r.created_at DESC",
  oldest: "r.created_at ASC",
  highest: "r.overall_score DESC NULLS LAST",
  lowest: "r.overall_score ASC NULLS LAST",
  updated: "r.updated_at DESC",
};
const base = `SELECT r.id,r.title,r.slug,r.summary,r.category_id,r.review_type,r.overall_score,r.status,r.created_at,r.updated_at,r.published_at,
  c.name AS category_name,c.root_type,
  (SELECT '/uploads/reviews/'||r.id||'/'||i.filename FROM review_images i WHERE i.review_id=r.id ORDER BY i.is_cover DESC,i.sort_order LIMIT 1) AS cover_url
  FROM reviews r JOIN categories c ON c.id=r.category_id`;
export async function listReviews(query = {}, admin = false) {
  const clauses = [],
    args = [];
  const add = (sql, value) => {
    args.push(value);
    clauses.push(sql.replace("?", `$${args.length}`));
  };
  if (!admin) add("r.status=?", "PUBLISHED");
  else if (
    query.status &&
    ["DRAFT", "PUBLISHED", "ARCHIVED"].includes(query.status)
  )
    add("r.status=?", query.status);
  if (query.type && templates[query.type]) add("r.review_type=?", query.type);
  if (query.categoryId) {
    assert(uuid(query.categoryId), "Invalid category ID.");
    add("r.category_id=?", query.categoryId);
  }
  if (query.tag)
    add(
      "EXISTS(SELECT 1 FROM review_tags rt JOIN tags t ON t.id=rt.tag_id WHERE rt.review_id=r.id AND t.slug=?)",
      slugify(query.tag),
    );
  if (query.q) {
    args.push(`%${cleanText(query.q, 120)}%`);
    const p = `$${args.length}`;
    clauses.push(
      `(r.title ILIKE ${p} OR r.summary ILIKE ${p} OR c.name ILIKE ${p} OR r.details->>'brand' ILIKE ${p} OR EXISTS(SELECT 1 FROM review_tags rt JOIN tags t ON t.id=rt.tag_id WHERE rt.review_id=r.id AND t.name ILIKE ${p}))`,
    );
  }
  for (const [key, col] of [
    ["brand", "r.details->>'brand'"],
    ["cuisine", "r.details->>'cuisine'"],
    ["location", "r.details->>'location'"],
    ["priceRange", "r.details->>'priceRange'"],
  ])
    if (query[key]) add(`${col} ILIKE ?`, `%${cleanText(query[key], 80)}%`);
  if (query.minRating !== undefined) {
    const n = score(query.minRating);
    assert(!Number.isNaN(n), "Invalid minimum rating.");
    add("r.overall_score>=?", n);
  }
  if (query.maxRating !== undefined) {
    const n = score(query.maxRating);
    assert(!Number.isNaN(n), "Invalid maximum rating.");
    add("r.overall_score<=?", n);
  }
  if (query.minPrice !== undefined) {
    const n = Number(query.minPrice);
    assert(Number.isFinite(n) && n >= 0, "Invalid minimum price.");
    add(
      "COALESCE(NULLIF(r.details->>'price','')::numeric,NULLIF(r.details->>'pricePaid','')::numeric)>=?",
      n,
    );
  }
  if (query.maxPrice !== undefined) {
    const n = Number(query.maxPrice);
    assert(Number.isFinite(n) && n >= 0, "Invalid maximum price.");
    add(
      "COALESCE(NULLIF(r.details->>'price','')::numeric,NULLIF(r.details->>'pricePaid','')::numeric)<=?",
      n,
    );
  }
  const limit = Math.min(Math.max(Number(query.limit) || 24, 1), 100),
    offset = Math.max(Number(query.offset) || 0, 0);
  const { rows } = await pool.query(
    `${base} ${clauses.length ? "WHERE " + clauses.join(" AND ") : ""} ORDER BY ${sortMap[query.sort] || sortMap.newest} LIMIT ${limit} OFFSET ${offset}`,
    args,
  );
  return rows;
}
export async function getReview(idOrSlug, admin = false) {
  const { rows } = await pool.query(
    `SELECT * FROM reviews WHERE ${uuid(idOrSlug) ? "id" : "slug"}=$1`,
    [idOrSlug],
  );
  const review = rows[0];
  assert(
    review && (admin || review.status === "PUBLISHED"),
    "Review not found.",
    404,
  );
  const [ratings, points, sections, tags, relations, images, dishes, trail] =
    await Promise.all([
      pool.query(
        "SELECT id,rating_key AS key,rating_label AS label,score,sort_order FROM review_ratings WHERE review_id=$1 ORDER BY sort_order",
        [review.id],
      ),
      pool.query(
        "SELECT id,type,text,sort_order FROM review_points WHERE review_id=$1 ORDER BY type,sort_order",
        [review.id],
      ),
      pool.query(
        "SELECT id,section_key AS key,title,content,sort_order FROM review_sections WHERE review_id=$1 ORDER BY sort_order",
        [review.id],
      ),
      pool.query(
        "SELECT t.id,t.name,t.slug FROM tags t JOIN review_tags rt ON rt.tag_id=t.id WHERE rt.review_id=$1 ORDER BY t.name",
        [review.id],
      ),
      pool.query(
        `SELECT r.id,r.title,r.slug,r.review_type,r.overall_score FROM reviews r JOIN review_relations x ON x.related_id=r.id WHERE x.review_id=$1 AND ($2 OR r.status='PUBLISHED') ORDER BY r.title`,
        [review.id, admin],
      ),
      pool.query(
        `SELECT *, '/uploads/reviews/'||review_id||'/'||filename AS url, '/uploads/reviews/'||review_id||'/'||thumbnail_filename AS thumbnail_url FROM review_images WHERE review_id=$1 ORDER BY sort_order,created_at`,
        [review.id],
      ),
      pool.query(
        "SELECT * FROM review_dishes WHERE review_id=$1 ORDER BY sort_order",
        [review.id],
      ),
      categoryTrail(review.category_id),
    ]);
  let related = relations.rows;
  if (!related.length) {
    related = (
      await pool.query(
        `SELECT r.id,r.title,r.slug,r.review_type,r.overall_score FROM reviews r
         WHERE r.status='PUBLISHED' AND r.id<>$1 AND (
           r.category_id=$2 OR r.details->>'brand'=$3 OR EXISTS (
             SELECT 1 FROM review_tags mine JOIN review_tags theirs ON theirs.tag_id=mine.tag_id
             WHERE mine.review_id=$1 AND theirs.review_id=r.id
           )
         ) ORDER BY
           (CASE WHEN r.category_id=$2 THEN 2 ELSE 0 END +
            CASE WHEN r.details->>'brand'=$3 THEN 1 ELSE 0 END) DESC,
           r.overall_score DESC NULLS LAST LIMIT 4`,
        [
          review.id,
          review.category_id,
          review.details.brand || "__no_brand_match__",
        ],
      )
    ).rows;
  }
  const logo = images.rows.find((x) => x.id === review.logo_image_id);
  return {
    ...review,
    logo_url: logo?.thumbnail_url || null,
    ratings: ratings.rows,
    points: points.rows,
    sections: sections.rows,
    tags: tags.rows,
    related,
    manual_related: relations.rows,
    images: images.rows,
    dishes: dishes.rows,
    trail,
  };
}
function validate(input, root) {
  const template = templates[root];
  assert(template, "Invalid review type.");
  assert(
    String(input.title || "").trim().length <= 180,
    "Title must be 180 characters or fewer.",
  );
  const title = cleanText(input.title, 180);
  assert(title, "Title is required.");
  assert(
    String(input.summary || "").trim().length <= 800,
    "Summary must be 800 characters or fewer.",
  );
  const summary = cleanText(input.summary, 800);
  assert(
    input.status === undefined ||
      ["DRAFT", "PUBLISHED", "ARCHIVED"].includes(input.status),
    "Invalid review status.",
  );
  const status = ["DRAFT", "PUBLISHED", "ARCHIVED"].includes(input.status)
    ? input.status
    : "DRAFT";
  if (status === "PUBLISHED")
    assert(summary, "A summary is required to publish.");
  assert(
    input.overallMode === undefined ||
      ["MANUAL", "CALCULATED"].includes(input.overallMode),
    "Invalid overall rating mode.",
  );
  const mode = input.overallMode === "CALCULATED" ? "CALCULATED" : "MANUAL";
  const ratings = Array.isArray(input.ratings) ? input.ratings : [];
  const allowed = new Map(template.ratings.map((x) => [x.key, x.label]));
  const seen = new Set();
  const cleanedRatings = ratings
    .filter(
      (x) => x && x.score !== "" && x.score !== null && x.score !== undefined,
    )
    .map((x, index) => {
      assert(
        allowed.has(x.key) && !seen.has(x.key),
        "Invalid or duplicate rating.",
      );
      seen.add(x.key);
      const n = score(x.score);
      assert(!Number.isNaN(n), "Ratings must be between 0 and 10.");
      assert(
        hasValidRatingPrecision(x.score),
        "Ratings can have one decimal place at most.",
      );
      return { key: x.key, label: allowed.get(x.key), score: n, order: index };
    });
  let overall = score(input.overallScore);
  assert(!Number.isNaN(overall), "Overall score must be between 0 and 10.");
  if (mode === "MANUAL")
    assert(
      hasValidRatingPrecision(input.overallScore),
      "Overall rating can have one decimal place at most.",
    );
  if (mode === "CALCULATED")
    overall = cleanedRatings.length
      ? Math.round(
          (cleanedRatings.reduce((sum, x) => sum + x.score, 0) /
            cleanedRatings.length) *
            10,
        ) / 10
      : null;
  const details = {};
  for (const field of template.fields) {
    assert(
      String(input.details?.[field.key] || "").trim().length <= 1000,
      `${field.label} must be 1,000 characters or fewer.`,
    );
    const value = cleanText(input.details?.[field.key], 1000);
    if (value) details[field.key] = value;
  }
  if (details.ownershipStatus)
    assert(
      ["Owned", "Previously Owned", "Borrowed / Tested", "Store Demo"].includes(
        details.ownershipStatus,
      ),
      "Invalid ownership status.",
    );
  if (details.priceRange)
    assert(
      ["$", "$$", "$$$", "$$$$"].includes(details.priceRange),
      "Invalid price range.",
    );
  for (const key of ["price", "pricePaid", "currentPrice", "pricePerUnit"])
    if (details[key])
      assert(
        /^\d+(\.\d{1,2})?$/.test(details[key]),
        `${key} must be a positive number.`,
      );
  for (const key of ["website", "mapsUrl"])
    if (details[key]) {
      let valid = false;
      try {
        valid = ["http:", "https:"].includes(new URL(details[key]).protocol);
      } catch {}
      assert(valid, `${key} must be a full http:// or https:// URL.`);
    }
  const allowedSections = new Map(
    template.sections.map((x) => [x.key, x.label]),
  );
  const sectionKeys = new Set();
  const sections = (Array.isArray(input.sections) ? input.sections : [])
    .filter((x) => x && hasMeaningfulRichText(x.content))
    .map((x, index) => {
      assert(
        allowedSections.has(x.key) && !sectionKeys.has(x.key),
        "Invalid or duplicate section.",
      );
      sectionKeys.add(x.key);
      return {
        key: x.key,
        title: allowedSections.get(x.key),
        content: rich(x.content),
        order: index,
      };
    })
    .filter((x) => hasMeaningfulRichText(x.content));
  const points = (Array.isArray(input.points) ? input.points : [])
    .filter((x) => x && String(x.text || "").trim())
    .map((x, index) => {
      assert(
        String(x.text).length <= 500,
        "Pros and cons must be 500 characters or fewer.",
      );
      return { type: x.type, text: cleanText(x.text, 500), order: index };
    });
  assert(
    points.every((x) => ["PRO", "CON"].includes(x.type)),
    "Invalid pro or con.",
  );
  assert(
    (Array.isArray(input.tags) ? input.tags : []).filter(Boolean).length <= 30,
    "Use no more than 30 tags.",
  );
  assert(
    (Array.isArray(input.tags) ? input.tags : []).every(
      (x) => String(x).trim().length <= 60,
    ),
    "Each tag must be 60 characters or fewer.",
  );
  const tags = [
    ...new Set(
      (Array.isArray(input.tags) ? input.tags : [])
        .map((x) => cleanText(x, 60))
        .filter(Boolean),
    ),
  ].slice(0, 30);
  const relations = [
    ...new Set(
      (Array.isArray(input.relatedIds) ? input.relatedIds : []).filter(uuid),
    ),
  ].slice(0, 30);
  const dishes =
    root === "RESTAURANT"
      ? (Array.isArray(input.dishes) ? input.dishes : [])
          .filter(
            (x) =>
              x &&
              [x.name, x.price, x.comment, x.score, x.imageId].some(
                (value) =>
                  value !== "" && value !== null && value !== undefined,
              ),
          )
          .map((x, index) => {
            assert(
              String(x.name || "").trim(),
              "Enter a dish name or remove the row.",
            );
            assert(
              String(x.name).length <= 120,
              "Dish name must be 120 characters or fewer.",
            );
            assert(
              String(x.price || "").length <= 60,
              "Dish price must be 60 characters or fewer.",
            );
            assert(
              String(x.comment || "").length <= 500,
              "Dish comment must be 500 characters or fewer.",
            );
            const n = score(x.score);
            assert(!Number.isNaN(n), "Dish rating must be between 0 and 10.");
            assert(
              hasValidRatingPrecision(x.score),
              "Dish rating can have one decimal place at most.",
            );
            return {
              name: cleanText(x.name, 120),
              price: cleanText(x.price, 60),
              score: n,
              comment: cleanText(x.comment, 500),
              imageId: uuid(x.imageId) ? x.imageId : null,
              order: index,
            };
          })
      : [];
  const reviewDate = input.reviewDate || null;
  if (reviewDate)
    assert(
      /^\d{4}-\d{2}-\d{2}$/.test(reviewDate) &&
        !Number.isNaN(Date.parse(reviewDate)) &&
        new Date(reviewDate).toISOString().slice(0, 10) === reviewDate,
      "Invalid review date.",
    );
  assert(
    String(input.notes || "").length <= 2000,
    "Private notes must be 2,000 characters or fewer.",
  );
  return {
    title,
    summary,
    status,
    mode,
    overall,
    details,
    ratings: cleanedRatings,
    sections,
    points,
    tags,
    relations,
    dishes,
    body: hasMeaningfulRichText(input.body) ? rich(input.body) : "",
    notes: cleanText(input.notes, 2000),
    reviewDate,
  };
}
async function saveChildren(client, id, data) {
  for (const table of [
    "review_ratings",
    "review_points",
    "review_sections",
    "review_tags",
    "review_relations",
    "review_dishes",
  ])
    await client.query(`DELETE FROM ${table} WHERE review_id=$1`, [id]);
  for (const x of data.ratings)
    await client.query(
      "INSERT INTO review_ratings(review_id,rating_key,rating_label,score,sort_order) VALUES($1,$2,$3,$4,$5)",
      [id, x.key, x.label, x.score, x.order],
    );
  for (const x of data.points)
    await client.query(
      "INSERT INTO review_points(review_id,type,text,sort_order) VALUES($1,$2,$3,$4)",
      [id, x.type, x.text, x.order],
    );
  for (const x of data.sections)
    await client.query(
      "INSERT INTO review_sections(review_id,section_key,title,content,sort_order) VALUES($1,$2,$3,$4,$5)",
      [id, x.key, x.title, x.content, x.order],
    );
  for (const name of data.tags) {
    const slug = slugify(name);
    const tag = (
      await client.query(
        "INSERT INTO tags(name,slug) VALUES($1,$2) ON CONFLICT(slug) DO UPDATE SET name=EXCLUDED.name RETURNING id",
        [name, slug],
      )
    ).rows[0];
    await client.query(
      "INSERT INTO review_tags(review_id,tag_id) VALUES($1,$2)",
      [id, tag.id],
    );
  }
  for (const related of data.relations) {
    assert(related !== id, "A review cannot relate to itself.");
    const exists = await client.query("SELECT 1 FROM reviews WHERE id=$1", [
      related,
    ]);
    assert(exists.rowCount, "Related review not found.");
    await client.query(
      "INSERT INTO review_relations(review_id,related_id) VALUES($1,$2)",
      [id, related],
    );
  }
  for (const x of data.dishes) {
    if (x.imageId)
      assert(
        (
          await client.query(
            "SELECT 1 FROM review_images WHERE id=$1 AND review_id=$2",
            [x.imageId, id],
          )
        ).rowCount,
        "Dish image must belong to this review.",
      );
    await client.query(
      "INSERT INTO review_dishes(review_id,name,price,score,comment,image_id,sort_order) VALUES($1,$2,$3,$4,$5,$6,$7)",
      [id, x.name, x.price, x.score, x.comment, x.imageId, x.order],
    );
  }
}
export async function saveReview(input, id = null) {
  if (id) assert(uuid(id), "Invalid review ID.");
  assert(uuid(input.categoryId), "Choose a category.");
  return transaction(async (client) => {
    const category = (
      await client.query("SELECT * FROM categories WHERE id=$1", [
        input.categoryId,
      ])
    ).rows[0];
    assert(category, "Category not found.", 404);
    let previous = null;
    if (id) {
      previous = (
        await client.query("SELECT * FROM reviews WHERE id=$1 FOR UPDATE", [id])
      ).rows[0];
      assert(previous, "Review not found.", 404);
      assert(
        previous.review_type === category.root_type,
        "Review cannot move to another root.",
      );
    }
    const data = validate(input, category.root_type);
    let slug = previous?.slug || slugify(data.title),
      reviewId = id;
    if (!previous) {
      const base = slug;
      let n = 2;
      while (
        (await client.query("SELECT 1 FROM reviews WHERE slug=$1", [slug]))
          .rowCount
      ) {
        slug = `${base}-${n++}`;
      }
    }
    if (previous) {
      await client.query(
        `UPDATE reviews SET title=$1,summary=$2,category_id=$3,body=$4,details=$5,overall_mode=$6,overall_score=$7,status=$8,review_date=$9,notes=$10,published_at=CASE WHEN $8='PUBLISHED' THEN COALESCE(published_at,now()) ELSE published_at END WHERE id=$11`,
        [
          data.title,
          data.summary,
          input.categoryId,
          data.body,
          data.details,
          data.mode,
          data.overall,
          data.status,
          data.reviewDate,
          data.notes,
          id,
        ],
      );
    } else {
      reviewId = (
        await client.query(
          `INSERT INTO reviews(title,slug,summary,category_id,review_type,body,details,overall_mode,overall_score,status,review_date,notes,published_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,CASE WHEN $10='PUBLISHED' THEN now() ELSE NULL END) RETURNING id`,
          [
            data.title,
            slug,
            data.summary,
            input.categoryId,
            category.root_type,
            data.body,
            data.details,
            data.mode,
            data.overall,
            data.status,
            data.reviewDate,
            data.notes,
          ],
        )
      ).rows[0].id;
    }
    await saveChildren(client, reviewId, data);
    return { id: reviewId, slug, status: data.status };
  });
}
export async function duplicateReview(id) {
  const original = await getReview(id, true);
  const copy = await saveReview({
    title: `${original.title} (Copy)`,
    summary: original.summary,
    categoryId: original.category_id,
    body: original.body,
    details: original.details,
    overallMode: original.overall_mode,
    overallScore: original.overall_score,
    status: "DRAFT",
    reviewDate: original.review_date
      ? new Date(original.review_date).toISOString().slice(0, 10)
      : null,
    notes: original.notes,
    ratings: original.ratings,
    points: original.points,
    sections: original.sections,
    tags: original.tags.map((x) => x.name),
    relatedIds: original.manual_related.map((x) => x.id),
    dishes: original.dishes.map((x) => ({ ...x, imageId: null })),
  });
  return copy;
}
export async function deleteReview(id) {
  assert(uuid(id), "Invalid review ID.");
  const folder = path.join(uploadDir, "reviews", id);
  const staged = path.join(uploadDir, "reviews", `.deleting-${id}`);
  let moved = false;
  try {
    await fs.rename(folder, staged);
    moved = true;
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  try {
    const result = await pool.query(
      "DELETE FROM reviews WHERE id=$1 RETURNING id",
      [id],
    );
    assert(result.rowCount, "Review not found.", 404);
  } catch (e) {
    if (moved) await fs.rename(staged, folder).catch(console.error);
    throw e;
  }
  if (moved)
    await fs
      .rm(staged, { recursive: true, force: true })
      .catch((e) =>
        console.error("Review deleted; staged images need cleanup:", staged, e),
      );
}
