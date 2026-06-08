-- ============================================================
-- KylymbaDisk · FTS5 full-text search for files
-- ============================================================

CREATE VIRTUAL TABLE IF NOT EXISTS files_fts USING fts5(
  name,
  description,
  content='files',
  content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS files_ai AFTER INSERT ON files BEGIN
  INSERT INTO files_fts (rowid, name, description) VALUES (new.rowid, new.name, COALESCE(new.description, ''));
END;

CREATE TRIGGER IF NOT EXISTS files_ad AFTER DELETE ON files BEGIN
  INSERT INTO files_fts (files_fts, rowid, name, description) VALUES ('delete', old.rowid, old.name, COALESCE(old.description, ''));
END;

CREATE TRIGGER IF NOT EXISTS files_au AFTER UPDATE ON files BEGIN
  INSERT INTO files_fts (files_fts, rowid, name, description) VALUES ('delete', old.rowid, old.name, COALESCE(old.description, ''));
  INSERT INTO files_fts (rowid, name, description) VALUES (new.rowid, new.name, COALESCE(new.description, ''));
END;
