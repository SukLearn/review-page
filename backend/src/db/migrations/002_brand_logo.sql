ALTER TABLE reviews ADD COLUMN IF NOT EXISTS logo_image_id uuid REFERENCES review_images(id) ON DELETE SET NULL;

