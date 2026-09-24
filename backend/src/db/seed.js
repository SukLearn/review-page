import { pool } from "./pool.js";
import { saveReview } from "../services/reviews.js";
const paths = [
  ["PRODUCT", ["Technology", "Audio", "Earbuds"]],
  ["BRAND", ["Technology"]],
  ["RESTAURANT", ["Tbilisi", "Georgian"]],
  ["RESTAURANT", ["Tbilisi", "Burger"]],
  ["FOOD", ["Drinks", "Coffee"]],
  ["FOOD", ["Drinks", "Energy Drinks"]],
  ["FOOD", ["Supplements", "Protein Powder"]],
];
async function ensurePath(rootType, names) {
  let parent = (
    await pool.query(
      "SELECT id FROM categories WHERE root_type=$1 AND is_root=true",
      [rootType],
    )
  ).rows[0].id;
  for (const name of names) {
    let found = (
      await pool.query(
        "SELECT id FROM categories WHERE parent_id=$1 AND name=$2",
        [parent, name],
      )
    ).rows[0];
    if (!found)
      found = (
        await pool.query(
          "INSERT INTO categories(name,slug,parent_id,root_type) VALUES($1,$2,$3,$4) RETURNING id",
          [
            name,
            name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
            parent,
            rootType,
          ],
        )
      ).rows[0];
    parent = found.id;
  }
  return parent;
}
try {
  for (const [root, names] of paths) await ensurePath(root, names);
  const samples = [
    {
      title: "Wireless earbuds: daily listening",
      root: "PRODUCT",
      path: ["Technology", "Audio", "Earbuds"],
      summary:
        "A sample product review showing the structured template, scores, and real editing flow.",
      details: {
        brand: "Sample Audio",
        model: "Everyday One",
        pricePaid: "129",
        currency: "GEL",
        ownershipStatus: "Owned",
        usagePeriod: "Three months",
      },
      ratings: [
        { key: "buildQuality", score: 8.5 },
        { key: "design", score: 8.0 },
        { key: "performance", score: 8.7 },
        { key: "reliability", score: 8.1 },
        { key: "features", score: 8.2 },
        { key: "value", score: 8.8 },
      ],
      points: [
        { type: "PRO", text: "Comfortable for long listening" },
        { type: "PRO", text: "Simple controls" },
        { type: "CON", text: "Case is a little bulky" },
      ],
      sections: [
        {
          key: "overview",
          content:
            "<p>This is a demonstration review. Replace it with your own experience in the editor.</p>",
        },
        {
          key: "finalThoughts",
          content:
            "<p>A useful starting point for reviewing everyday audio gear.</p>",
        },
      ],
      tags: ["audio", "wireless"],
    },
    {
      title: "Sample Audio brand overview",
      root: "BRAND",
      path: ["Technology"],
      summary:
        "An example brand page to demonstrate related products and brand-specific ratings.",
      details: { country: "Georgia", mainCategories: "Audio" },
      ratings: [
        { key: "productQuality", score: 8.0 },
        { key: "reliability", score: 7.8 },
        { key: "value", score: 8.4 },
      ],
      points: [{ type: "PRO", text: "Clear product range" }],
      sections: [
        {
          key: "about",
          content:
            "<p>A demo brand profile. Add your own observations before sharing publicly.</p>",
        },
      ],
      tags: ["audio", "brand"],
    },
    {
      title: "A Georgian restaurant visit",
      root: "RESTAURANT",
      path: ["Tbilisi", "Georgian"],
      summary:
        "A sample restaurant review with dishes, price range, and visit notes.",
      details: { location: "Tbilisi", cuisine: "Georgian", priceRange: "$$" },
      ratings: [
        { key: "food", score: 8.9 },
        { key: "service", score: 8.2 },
        { key: "atmosphere", score: 8.5 },
        { key: "value", score: 8.3 },
      ],
      points: [{ type: "PRO", text: "Warm atmosphere" }],
      sections: [
        {
          key: "overview",
          content:
            "<p>This sample shows how restaurant visits are presented.</p>",
        },
      ],
      dishes: [
        {
          name: "Khinkali",
          price: "18 GEL",
          score: 8.5,
          comment: "Example dish entry.",
        },
      ],
      tags: ["tbilisi", "georgian"],
    },
    {
      title: "Everyday coffee blend",
      root: "FOOD",
      path: ["Drinks", "Coffee"],
      summary: "A sample tasting page for packaged food and drinks.",
      details: {
        brand: "Sample Roasters",
        weightVolume: "250 g",
        price: "24",
        currency: "GEL",
        ingredients: "Roasted coffee beans",
      },
      ratings: [
        { key: "taste", score: 8.4 },
        { key: "texture", score: 8.0 },
        { key: "quality", score: 8.6 },
        { key: "value", score: 8.1 },
        { key: "packaging", score: 7.9 },
      ],
      points: [
        { type: "PRO", text: "Balanced flavor" },
        { type: "CON", text: "Small bag" },
      ],
      sections: [
        {
          key: "taste",
          content:
            "<p>A demonstration tasting note that can be replaced with your own.</p>",
        },
      ],
      tags: ["coffee", "drinks"],
    },
  ];
  for (const item of samples) {
    if (
      (await pool.query("SELECT 1 FROM reviews WHERE title=$1", [item.title]))
        .rowCount
    )
      continue;
    const categoryId = await ensurePath(item.root, item.path);
    await saveReview({
      ...item,
      categoryId,
      overallMode: "CALCULATED",
      status: "PUBLISHED",
      reviewDate: new Date().toISOString().slice(0, 10),
    });
  }
  console.log("Development categories and sample reviews ready.");
} finally {
  await pool.end();
}
