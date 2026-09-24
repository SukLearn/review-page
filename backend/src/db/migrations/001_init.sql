CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL UNIQUE,
  password_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(120) NOT NULL,
  slug varchar(140) NOT NULL, description varchar(600) NOT NULL DEFAULT '',
  parent_id uuid REFERENCES categories(id) ON DELETE RESTRICT,
  root_type text NOT NULL CHECK (root_type IN ('PRODUCT','BRAND','RESTAURANT','FOOD')),
  is_root boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(parent_id,slug), CHECK ((is_root AND parent_id IS NULL) OR NOT is_root)
);
CREATE UNIQUE INDEX IF NOT EXISTS categories_one_root ON categories(root_type) WHERE is_root;
CREATE UNIQUE INDEX IF NOT EXISTS categories_root_slug ON categories(slug) WHERE parent_id IS NULL;
CREATE INDEX IF NOT EXISTS categories_parent_idx ON categories(parent_id);
CREATE OR REPLACE FUNCTION enforce_category_tree() RETURNS trigger AS $$
DECLARE parent_root text; loop_found boolean;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.is_root AND (NEW.parent_id IS DISTINCT FROM OLD.parent_id OR NEW.root_type <> OLD.root_type OR NOT NEW.is_root) THEN
    RAISE EXCEPTION 'Root categories cannot be moved or changed';
  END IF;
  IF NEW.is_root AND NEW.parent_id IS NOT NULL THEN RAISE EXCEPTION 'A root cannot have a parent'; END IF;
  IF NOT NEW.is_root AND NEW.parent_id IS NULL THEN RAISE EXCEPTION 'A subcategory requires a parent'; END IF;
  IF NEW.parent_id IS NOT NULL THEN
    SELECT root_type INTO parent_root FROM categories WHERE id=NEW.parent_id;
    IF parent_root IS NULL OR parent_root <> NEW.root_type THEN RAISE EXCEPTION 'Category must stay within its root'; END IF;
    WITH RECURSIVE descendants AS (
      SELECT id FROM categories WHERE id=NEW.id
      UNION ALL SELECT c.id FROM categories c JOIN descendants d ON c.parent_id=d.id
    ) SELECT EXISTS(SELECT 1 FROM descendants WHERE id=NEW.parent_id) INTO loop_found;
    IF loop_found THEN RAISE EXCEPTION 'Circular category relationship'; END IF;
  END IF;
  NEW.updated_at=now(); RETURN NEW;
END; $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS category_tree_guard ON categories;
CREATE TRIGGER category_tree_guard BEFORE INSERT OR UPDATE ON categories FOR EACH ROW EXECUTE FUNCTION enforce_category_tree();
CREATE TABLE IF NOT EXISTS reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title varchar(180) NOT NULL,
  slug varchar(200) NOT NULL UNIQUE, summary varchar(800) NOT NULL DEFAULT '',
  category_id uuid NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  review_type text NOT NULL CHECK (review_type IN ('PRODUCT','BRAND','RESTAURANT','FOOD')),
  body text NOT NULL DEFAULT '', details jsonb NOT NULL DEFAULT '{}'::jsonb,
  overall_mode text NOT NULL DEFAULT 'MANUAL' CHECK (overall_mode IN ('MANUAL','CALCULATED')),
  overall_score numeric(3,1) CHECK (overall_score BETWEEN 0 AND 10),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PUBLISHED','ARCHIVED')),
  review_date date, notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), published_at timestamptz
);
CREATE INDEX IF NOT EXISTS reviews_category_idx ON reviews(category_id);
CREATE INDEX IF NOT EXISTS reviews_status_idx ON reviews(status);
CREATE INDEX IF NOT EXISTS reviews_type_idx ON reviews(review_type);
CREATE INDEX IF NOT EXISTS reviews_updated_idx ON reviews(updated_at DESC);
CREATE INDEX IF NOT EXISTS reviews_search_idx ON reviews USING gin(to_tsvector('simple', title || ' ' || summary || ' ' || coalesce(details->>'brand','')));
CREATE OR REPLACE FUNCTION enforce_review_root() RETURNS trigger AS $$
BEGIN
  IF (SELECT root_type FROM categories WHERE id=NEW.category_id) IS DISTINCT FROM NEW.review_type THEN
    RAISE EXCEPTION 'Review type must match category root';
  END IF;
  NEW.updated_at=now(); RETURN NEW;
END; $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS review_root_guard ON reviews;
CREATE TRIGGER review_root_guard BEFORE INSERT OR UPDATE ON reviews FOR EACH ROW EXECUTE FUNCTION enforce_review_root();
CREATE TABLE IF NOT EXISTS review_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), review_id uuid NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  rating_key varchar(60) NOT NULL, rating_label varchar(80) NOT NULL,
  score numeric(3,1) NOT NULL CHECK (score BETWEEN 0 AND 10), sort_order integer NOT NULL DEFAULT 0,
  UNIQUE(review_id,rating_key)
);
CREATE TABLE IF NOT EXISTS review_points (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), review_id uuid NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  type text NOT NULL CHECK(type IN ('PRO','CON')), text varchar(500) NOT NULL,
  sort_order integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS review_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), review_id uuid NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  section_key varchar(80) NOT NULL, title varchar(100) NOT NULL,
  content text NOT NULL, sort_order integer NOT NULL DEFAULT 0, UNIQUE(review_id,section_key)
);
CREATE TABLE IF NOT EXISTS tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(60) NOT NULL,
  slug varchar(70) NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS review_tags (
  review_id uuid NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  tag_id uuid NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY(review_id,tag_id)
);
CREATE INDEX IF NOT EXISTS review_tags_tag_idx ON review_tags(tag_id);
CREATE TABLE IF NOT EXISTS review_relations (
  review_id uuid NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  related_id uuid NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  PRIMARY KEY(review_id,related_id), CHECK(review_id <> related_id)
);
CREATE TABLE IF NOT EXISTS review_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), review_id uuid NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  filename text NOT NULL, thumbnail_filename text NOT NULL, original_filename text NOT NULL,
  mime_type varchar(40) NOT NULL, size integer NOT NULL CHECK(size > 0),
  width integer NOT NULL CHECK(width > 0), height integer NOT NULL CHECK(height > 0),
  sort_order integer NOT NULL DEFAULT 0, is_cover boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS review_one_cover ON review_images(review_id) WHERE is_cover;
CREATE INDEX IF NOT EXISTS review_images_review_idx ON review_images(review_id);
CREATE TABLE IF NOT EXISTS review_dishes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), review_id uuid NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  name varchar(120) NOT NULL, price varchar(60) NOT NULL DEFAULT '',
  score numeric(3,1) CHECK(score BETWEEN 0 AND 10), comment varchar(500) NOT NULL DEFAULT '',
  image_id uuid REFERENCES review_images(id) ON DELETE SET NULL, sort_order integer NOT NULL DEFAULT 0
);
INSERT INTO categories(name,slug,description,root_type,is_root) VALUES
('Product Reviews','products','Hands-on reviews of things made to use.','PRODUCT',true),
('Brand Reviews','brands','The bigger picture on the names behind the products.','BRAND',true),
('Restaurant Reviews','restaurants','Places worth sitting down for.','RESTAURANT',true),
('Food Reviews','food','A closer look at what is on the plate or shelf.','FOOD',true)
ON CONFLICT DO NOTHING;
