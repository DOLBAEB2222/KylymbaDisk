-- ============================================================
-- KylymbaDisk · Tables & indexes (part 1 of 2)
-- ============================================================

-- ---- USERS ----
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  display_name TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  totp_secret TEXT,
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  avatar_color TEXT NOT NULL DEFAULT '#A855F7',
  last_login_at INTEGER,
  last_login_ip TEXT,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_idx ON users (username);

-- ---- SESSIONS ----
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  ip TEXT NOT NULL,
  user_agent TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX IF NOT EXISTS sessions_token_idx ON sessions (token_hash);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at);

-- ---- FOLDERS ----
CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  parent_id TEXT,
  path TEXT NOT NULL DEFAULT '/',
  color TEXT NOT NULL DEFAULT '#A855F7',
  icon TEXT NOT NULL DEFAULT 'folder',
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS folders_parent_idx ON folders (parent_id);
CREATE INDEX IF NOT EXISTS folders_owner_idx ON folders (owner_id);
CREATE INDEX IF NOT EXISTS folders_name_idx ON folders (name);
CREATE INDEX IF NOT EXISTS folders_deleted_idx ON folders (deleted_at);

-- ---- FILES ----
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
  size INTEGER NOT NULL,
  mime_type TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'other' CHECK (kind IN ('image','video','audio','document','archive','code','text','other')),
  extension TEXT NOT NULL DEFAULT '',
  hash TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  ref_count INTEGER NOT NULL DEFAULT 1,
  thumbnail_path TEXT,
  poster_path TEXT,
  hls_path TEXT,
  width INTEGER,
  height INTEGER,
  duration INTEGER,
  is_nsfw INTEGER NOT NULL DEFAULT 0,
  nsfw_score REAL,
  is_starred INTEGER NOT NULL DEFAULT 0,
  description TEXT,
  metadata TEXT,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL DEFAULT 1,
  parent_file_id TEXT,
  download_count INTEGER NOT NULL DEFAULT 0,
  view_count INTEGER NOT NULL DEFAULT 0,
  last_accessed_at INTEGER,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS files_folder_idx ON files (folder_id);
CREATE INDEX IF NOT EXISTS files_owner_idx ON files (owner_id);
CREATE INDEX IF NOT EXISTS files_hash_idx ON files (hash);
CREATE INDEX IF NOT EXISTS files_name_idx ON files (name);
CREATE INDEX IF NOT EXISTS files_kind_idx ON files (kind);
CREATE INDEX IF NOT EXISTS files_star_idx ON files (is_starred);
CREATE INDEX IF NOT EXISTS files_deleted_idx ON files (deleted_at);
CREATE INDEX IF NOT EXISTS files_size_idx ON files (size);
CREATE INDEX IF NOT EXISTS files_created_idx ON files (created_at);

-- ---- FILE VERSIONS ----
CREATE TABLE IF NOT EXISTS file_versions (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  size INTEGER NOT NULL,
  hash TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  change_note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS file_versions_file_idx ON file_versions (file_id);
CREATE UNIQUE INDEX IF NOT EXISTS file_versions_unique_idx ON file_versions (file_id, version_number);

-- ---- TAGS ----
CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#A855F7',
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX IF NOT EXISTS tags_name_idx ON tags (name);

-- ---- FILE TAGS ----
CREATE TABLE IF NOT EXISTS file_tags (
  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (file_id, tag_id)
);
CREATE INDEX IF NOT EXISTS file_tags_file_idx ON file_tags (file_id);
CREATE INDEX IF NOT EXISTS file_tags_tag_idx ON file_tags (tag_id);

-- ---- SHARES ----
CREATE TABLE IF NOT EXISTS shares (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('file', 'folder')),
  target_id TEXT NOT NULL,
  password_hash TEXT,
  expires_at INTEGER,
  max_downloads INTEGER,
  download_count INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX IF NOT EXISTS shares_token_idx ON shares (token);
CREATE INDEX IF NOT EXISTS shares_target_idx ON shares (target_type, target_id);

-- ---- ACTIVITY LOG ----
CREATE TABLE IF NOT EXISTS activity_log (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('file','folder','user','share','system','auth')),
  target_id TEXT,
  metadata TEXT,
  ip TEXT NOT NULL,
  user_agent TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS activity_user_idx ON activity_log (user_id);
CREATE INDEX IF NOT EXISTS activity_action_idx ON activity_log (action);
CREATE INDEX IF NOT EXISTS activity_target_idx ON activity_log (target_type, target_id);
CREATE INDEX IF NOT EXISTS activity_created_idx ON activity_log (created_at);

-- ---- LOGIN ATTEMPTS ----
CREATE TABLE IF NOT EXISTS login_attempts (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  ip TEXT NOT NULL,
  user_agent TEXT,
  success INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS login_attempts_username_idx ON login_attempts (username);
CREATE INDEX IF NOT EXISTS login_attempts_ip_idx ON login_attempts (ip);
CREATE INDEX IF NOT EXISTS login_attempts_created_idx ON login_attempts (created_at);

-- ---- APP SETTINGS ----
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

-- ---- SMART FOLDERS ----
CREATE TABLE IF NOT EXISTS smart_folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'sparkles',
  color TEXT NOT NULL DEFAULT '#A855F7',
  rules TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

-- ---- AUDIO PLAYLISTS ----
CREATE TABLE IF NOT EXISTS audio_playlists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  cover_color TEXT NOT NULL DEFAULT '#A855F7',
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE IF NOT EXISTS audio_playlist_items (
  id TEXT PRIMARY KEY,
  playlist_id TEXT NOT NULL REFERENCES audio_playlists(id) ON DELETE CASCADE,
  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS audio_playlist_items_playlist_idx ON audio_playlist_items (playlist_id, position);
CREATE INDEX IF NOT EXISTS audio_playlist_items_file_idx ON audio_playlist_items (file_id);
