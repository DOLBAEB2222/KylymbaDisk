-- Persistent chunked-upload state. Replaces the in-memory Map that used
-- to be lost on server restart, which caused in-progress uploads to 400
-- on their first chunk after a restart.
CREATE TABLE IF NOT EXISTS `upload_sessions` (
  `id` text PRIMARY KEY NOT NULL,
  `owner_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `filename` text NOT NULL,
  `size` integer NOT NULL,
  `mime_type` text NOT NULL,
  `folder_id` text,
  `description` text,
  `change_note` text,
  `tmp_path` text NOT NULL,
  `received_bytes` integer NOT NULL DEFAULT 0,
  `received_chunks` text NOT NULL DEFAULT '[]',
  `status` text NOT NULL DEFAULT 'active',
  `created_at` integer NOT NULL DEFAULT (unixepoch() * 1000),
  `updated_at` integer NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS `upload_sessions_owner_idx` ON `upload_sessions` (`owner_id`);
CREATE INDEX IF NOT EXISTS `upload_sessions_updated_idx` ON `upload_sessions` (`updated_at`);
CREATE INDEX IF NOT EXISTS `upload_sessions_status_idx` ON `upload_sessions` (`status`);
