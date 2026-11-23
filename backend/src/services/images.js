import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";
import { config } from "../config.js";
import { pool, transaction } from "../db/pool.js";
import { assert, httpError, safeFileName, uuid } from "../utils.js";
const root = config.uploadRoot;
const allowed = new Map([
  ["jpeg", "image/jpeg"],
  ["png", "image/png"],
  ["webp", "image/webp"],
]);
// libvips can also decode SVG (librsvg), TIFF, GIF, HEIF, PDF… from a buffer. Uploads are
// only ever JPEG/PNG/WebP, so every other decoder is disabled for the whole process: a
// crafted SVG/TIFF can no longer reach a vulnerable parser, even via the metadata probe.
sharp.block({ operation: ["VipsForeignLoad"] });
sharp.unblock({
  operation: [
    "VipsForeignLoadJpegBuffer",
    "VipsForeignLoadPngBuffer",
    "VipsForeignLoadWebpBuffer",
  ],
});
const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
/** File format from its leading "magic" bytes, independent of name and declared type. */
export function sniffImageFormat(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)
    return "jpeg";
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return "png";
  if (
    buffer.toString("latin1", 0, 4) === "RIFF" &&
    buffer.toString("latin1", 8, 12) === "WEBP"
  )
    return "webp";
  return null;
}
// Decompression-bomb guard, applied to every decode (not only the metadata probe).
const sharpInput = { failOn: "error", limitInputPixels: 100_000_000 };
const fitInside = (size) => ({
  width: size,
  height: size,
  fit: "inside",
  withoutEnlargement: true,
});

/**
 * Validates one upload and renders the full-size and thumbnail WebP variants. The magic
 * bytes, the declared MIME type and the decoder's verdict must all agree. Re-encoding
 * (content disarm) drops everything that is not pixels: EXIF/GPS, comments, text chunks,
 * trailing data and any script/HTML/PHP hidden in them.
 */
async function renderImage(file) {
  const sniffed = sniffImageFormat(file.buffer);
  assert(
    sniffed && file.mimetype === allowed.get(sniffed),
    "Only genuine JPEG, PNG, and WebP images are accepted.",
  );
  const meta = await sharp(file.buffer, sharpInput)
    .metadata()
    .catch(() => null);
  assert(
    meta?.format === sniffed,
    "Only genuine JPEG, PNG, and WebP images are accepted.",
  );
  // Both variants are encoded concurrently on libvips' thread pool (~15% faster than
  // sequentially, byte-identical output). EXIF/metadata is not copied to the output.
  // Decoder failures (truncated or corrupt data, pixel limit) are client errors, not 500s.
  const [full, thumbnail] = await Promise.all([
    sharp(file.buffer, sharpInput)
      .rotate()
      .resize(fitInside(2400))
      .webp({ quality: 84 })
      .toBuffer({ resolveWithObject: true }),
    sharp(file.buffer, sharpInput)
      .rotate()
      .resize(fitInside(560))
      .webp({ quality: 76 })
      .toBuffer(),
  ]).catch((error) => {
    throw httpError(
      400,
      /pixel limit/i.test(error.message)
        ? "The image dimensions are too large."
        : "The image is corrupt or incomplete and could not be processed.",
    );
  });
  return { full: full.data, info: full.info, thumbnail };
}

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
      const { full, info, thumbnail } = await renderImage(file);
      const id = crypto.randomUUID(),
        filename = `${id}.webp`,
        thumb = `${id}-thumb.webp`;
      const fullPath = path.join(dir, filename),
        thumbnailPath = path.join(dir, thumb);
      createdPaths.push(fullPath, thumbnailPath);
      await Promise.all([
        fs.writeFile(fullPath, full),
        fs.writeFile(thumbnailPath, thumbnail),
      ]);
      saved.push({
        id,
        filename,
        thumb,
        original: safeFileName(file.originalname),
        size: full.length,
        width: info.width,
        height: info.height,
      });
    }
    await transaction(async (client) => {
      // Lock the review row so concurrent uploads to the same review are serialized;
      // otherwise both could see "no images yet" and both try to insert the cover.
      const locked = await client.query(
        "SELECT 1 FROM reviews WHERE id=$1 FOR UPDATE",
        [reviewId],
      );
      assert(locked.rowCount, "Review not found.", 404);
      const { count, has_cover } = (
        await client.query(
          "SELECT count(*)::int AS count, coalesce(bool_or(is_cover),false) AS has_cover FROM review_images WHERE review_id=$1",
          [reviewId],
        )
      ).rows[0];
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
            !has_cover && i === 0,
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
