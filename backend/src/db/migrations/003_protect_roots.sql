CREATE OR REPLACE FUNCTION prevent_root_delete() RETURNS trigger AS $$
BEGIN
  IF OLD.is_root THEN RAISE EXCEPTION 'Root categories cannot be deleted'; END IF;
  RETURN OLD;
END; $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS root_delete_guard ON categories;
CREATE TRIGGER root_delete_guard BEFORE DELETE ON categories FOR EACH ROW EXECUTE FUNCTION prevent_root_delete();
