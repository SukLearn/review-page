import { pool } from "../db/pool.js";
import { assert, cleanText, slugify, uuid } from "../utils.js";
export async function listCategories() {
  const { rows } =
    await pool.query(`SELECT c.*, (SELECT count(*)::int FROM categories x WHERE x.parent_id=c.id) AS subcategory_count,
    (SELECT count(*)::int FROM reviews r WHERE r.category_id=c.id AND r.status='PUBLISHED') AS review_count
    FROM categories c ORDER BY c.is_root DESC,c.name`);
  return rows;
}
export async function categoryTrail(id, db = pool) {
  const { rows } = await db.query(
    `WITH RECURSIVE trail AS (SELECT *,0 AS depth FROM categories WHERE id=$1 UNION ALL SELECT c.*,t.depth+1 FROM categories c JOIN trail t ON c.id=t.parent_id) SELECT id,name,slug,root_type,is_root FROM trail ORDER BY depth DESC`,
    [id],
  );
  return rows;
}
export async function createCategory(input) {
  assert(uuid(input.parentId), "Choose a parent category.");
  const parent = (
    await pool.query("SELECT * FROM categories WHERE id=$1", [input.parentId])
  ).rows[0];
  assert(parent, "Parent category not found.", 404);
  const name = cleanText(input.name, 120);
  assert(name, "Category name is required.");
  const { rows } = await pool.query(
    "INSERT INTO categories(name,slug,description,parent_id,root_type) VALUES($1,$2,$3,$4,$5) RETURNING *",
    [
      name,
      slugify(name),
      cleanText(input.description, 600),
      parent.id,
      parent.root_type,
    ],
  );
  return rows[0];
}
export async function updateCategory(id, input) {
  assert(uuid(id), "Invalid category ID.");
  const current = (
    await pool.query("SELECT * FROM categories WHERE id=$1", [id])
  ).rows[0];
  assert(current, "Category not found.", 404);
  const name =
    input.name === undefined ? current.name : cleanText(input.name, 120);
  assert(name, "Category name is required.");
  if (current.is_root)
    assert(name === current.name, "Root category names are fixed.");
  const parentId =
    input.parentId === undefined ? current.parent_id : input.parentId;
  if (current.is_root)
    assert(parentId === null, "Root categories cannot be moved.");
  else assert(uuid(parentId), "Choose a parent category.");
  // Tree rules (same root, no cycles) are enforced by the category_tree_guard trigger;
  // its P0001 errors become 400 responses in the central error handler.
  const { rows } = await pool.query(
    "UPDATE categories SET name=$1,slug=$2,description=$3,parent_id=$4 WHERE id=$5 RETURNING *",
    [
      name,
      slugify(name),
      input.description === undefined
        ? current.description
        : cleanText(input.description, 600),
      parentId,
      id,
    ],
  );
  return rows[0];
}
export async function deleteCategory(id) {
  assert(uuid(id), "Invalid category ID.");
  const category = (
    await pool.query("SELECT * FROM categories WHERE id=$1", [id])
  ).rows[0];
  assert(category, "Category not found.", 404);
  assert(!category.is_root, "Root categories cannot be deleted.");
  const usage = (
    await pool.query(
      "SELECT (SELECT count(*) FROM categories WHERE parent_id=$1)::int AS children,(SELECT count(*) FROM reviews WHERE category_id=$1)::int AS reviews",
      [id],
    )
  ).rows[0];
  assert(
    !usage.children && !usage.reviews,
    "Move or delete contained categories and reviews first.",
    409,
  );
  await pool.query("DELETE FROM categories WHERE id=$1", [id]);
}
