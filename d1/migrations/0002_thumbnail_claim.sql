CREATE TRIGGER thumbnail_claim BEFORE INSERT ON clips WHEN NEW.thumbnail_object_key IS NOT NULL BEGIN
  DELETE FROM storage_cleanup WHERE object_key=NEW.thumbnail_object_key AND lease IS NULL AND not_before>unixepoch();
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'UPLOAD_EXPIRED') END;
END;
