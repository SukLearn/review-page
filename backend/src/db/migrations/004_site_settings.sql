CREATE TABLE IF NOT EXISTS site_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  site_name varchar(80) NOT NULL,
  site_tagline varchar(180) NOT NULL,
  hero_eyebrow varchar(80) NOT NULL,
  hero_lead varchar(160) NOT NULL,
  hero_highlight varchar(160) NOT NULL,
  hero_description varchar(500) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO site_settings (id, site_name, site_tagline, hero_eyebrow, hero_lead, hero_highlight, hero_description)
VALUES (1, 'Fieldnotes', 'Considered reviews, kept in one place.', 'THE PERSONAL REVIEW JOURNAL',
  'Good choices start with', 'honest opinions.',
  'Reviews based on actual experience. Explore the things worth your time, from the products you use to the places you visit.')
ON CONFLICT (id) DO NOTHING;
