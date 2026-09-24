import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";
import { pool, transaction } from "../db/pool.js";
import { assert, httpError, uuid } from "../utils.js";
const root = path.resolve(process.env.UPLOAD_DIR || "uploads");
const allowed = new Map([
  ["jpeg", "image/jpeg"],
  ["png", "image/png"],
  ["webp", "image/webp"],
]);
export async function storeImages(reviewId, files) {
  assert(uuid(reviewId), "Invalid review ID.");
  assert(files?.length, "Choose at least one image.");
  const review = (
    await pool.query("SELECT id FROM reviews WHERE id=$1", [reviewId])
  ).rows[0];
  assert(review, "Review not found.", 404);
  const dir = path.join(root, "reviews", reviewId);
  await fs.mkdir(dir, { recursive: true });
  const saved = [];
  const createdPaths = [];
  try {
    for (const file of files) {
      const meta = await sharp(file.buffer, {
        failOn: "error",
        limitInputPixels: 100000000,
      })
        .metadata()
        .catch(() => null);
      assert(
        meta &&
          allowed.has(meta.format) &&
          file.mimetype === allowed.get(meta.format),
        "Only genuine JPEG, PNG, and WebP images are accepted.",
      );
      const id = crypto.randomUUID(),
        filename = `${id}.webp`,
        thumb = `${id}-thumb.webp`;
      const full = await sharp(file.buffer)
        .rotate()
        .resize({
          width: 2400,
          height: 2400,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 84 })
        .toBuffer();
      const small = await sharp(file.buffer)
        .rotate()
        .resize({
          width: 560,
          height: 560,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 76 })
        .toBuffer();
      const fullPath = path.join(dir, filename),
        thumbnailPath = path.join(dir, thumb);
      createdPaths.push(fullPath, thumbnailPath);
      await fs.writeFile(fullPath, full);
      await fs.writeFile(thumbnailPath, small);
      saved.push({
        id,
        filename,
        thumb,
        original: file.originalname.slice(0, 200),
        size: full.length,
        width: (await sharp(full).metadata()).width,
        height: (await sharp(full).metadata()).height,
      });
    }
    await transaction(async (client) => {
      const count = Number(
        (
          await client.query(
            "SELECT count(*) FROM review_images WHERE review_id=$1",
            [reviewId],
          )
        ).rows[0].count,
      );
      for (let i = 0; i < saved.length; i++) {
        const x = saved[i];
        await client.query(
          "INSERT INTO review_images(id,review_id,filename,thumbnail_filename,original_filename,mime_type,size,width,height,sort_order,is_cover) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
          [
            x.id,
            reviewId,
            x.filename,
            x.thumb,
            x.original,
            "image/webp",
            x.size,
            x.width,
            x.height,
            count + i,
            count + i === 0,
          ],
        );
      }
    });
    return saved.map((x) => ({
      ...x,
      url: `/uploads/reviews/${reviewId}/${x.filename}`,
      thumbnail_url: `/uploads/reviews/${reviewId}/${x.thumb}`,
    }));
  } catch (e) {
    await Promise.all(createdPaths.map((file) => fs.rm(file, { force: true })));
    throw e;
  }
}
export async function deleteImage(id) {
  assert(uuid(id), "Invalid image ID.");
  const image = (
    await pool.query("SELECT * FROM review_images WHERE id=$1", [id])
  ).rows[0];
  assert(image, "Image not found.", 404);
  const dir = path.join(root, "reviews", image.review_id);
  const staged = [];
  try {
    for (const name of [image.filename, image.thumbnail_filename]) {
      const original = path.join(dir, name),
        temporary = `${original}.deleting-${id}`;
      try {
        await fs.rename(original, temporary);
        staged.push({ original, temporary });
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
    await transaction(async (client) => {
      await client.query("DELETE FROM review_images WHERE id=$1", [id]);
      if (image.is_cover)
        await client.query(
          "UPDATE review_images SET is_cover=true WHERE id=(SELECT id FROM review_images WHERE review_id=$1 ORDER BY sort_order,created_at LIMIT 1)",
          [image.review_id],
        );
    });
  } catch (error) {
    for (const file of staged)
      await fs.rename(file.temporary, file.original).catch(console.error);
    throw error;
  }
  await Promise.all(
    staged.map((file) =>
      fs
        .rm(file.temporary, { force: true })
        .catch((error) =>
          console.error(
            "Image deleted; staged file needs cleanup:",
            file.temporary,
            error,
          ),
        ),
    ),
  );
}
export async function reorderImages(reviewId, images) {
  assert(uuid(reviewId), "Invalid review ID.");
  assert(Array.isArray(images), "Image order is required.");
  return transaction(async (client) => {
    const owned = (
      await client.query("SELECT id FROM review_images WHERE review_id=$1", [
        reviewId,
      ])
    ).rows.map((x) => x.id);
    assert(
      images.length === owned.length &&
        new Set(images).size === owned.length &&
        images.every((x) => owned.includes(x)),
      "Image list must include every image once.",
    );
    for (let i = 0; i < images.length; i++)
      await client.query("UPDATE review_images SET sort_order=$1 WHERE id=$2", [
        i,
        images[i],
      ]);
  });
}
export async function setCover(reviewId, imageId) {
  assert(uuid(reviewId) && uuid(imageId), "Invalid image ID.");
  await transaction(async (client) => {
    const owned = await client.query(
      "SELECT 1 FROM review_images WHERE review_id=$1 AND id=$2",
      [reviewId, imageId],
    );
    assert(owned.rowCount, "Image not found in this review.", 404);
    await client.query(
      "UPDATE review_images SET is_cover=false WHERE review_id=$1",
      [reviewId],
    );
    await client.query("UPDATE review_images SET is_cover=true WHERE id=$1", [
      imageId,
    ]);
  });
}
export async function setBrandLogo(reviewId, imageId) {
  assert(uuid(reviewId) && uuid(imageId), "Invalid image ID.");
  const { rows } = await pool.query(
    `UPDATE reviews SET logo_image_id=$2 WHERE id=$1 AND review_type='BRAND'
    AND EXISTS(SELECT 1 FROM review_images WHERE id=$2 AND review_id=$1) RETURNING id`,
    [reviewId, imageId],
  );
  assert(rows[0], "Choose an image from this brand review.", 404);
}
export function uploadRoot() {
  return root;
}
