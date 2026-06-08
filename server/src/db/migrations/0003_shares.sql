-- Migration 0003: Share extensions (allow/visit counts)
ALTER TABLE shares ADD COLUMN visit_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE shares ADD COLUMN allow_download INTEGER NOT NULL DEFAULT 1;
ALTER TABLE shares ADD COLUMN allow_preview INTEGER NOT NULL DEFAULT 1;
