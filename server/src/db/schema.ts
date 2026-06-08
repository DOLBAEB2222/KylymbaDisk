import { sqliteTable, text, integer, index, uniqueIndex, primaryKey } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

const timestamps = {
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
};

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    username: text('username').notNull(),
    displayName: text('display_name'),
    passwordHash: text('password_hash').notNull(),
    role: text('role', { enum: ['admin', 'user'] }).notNull().default('user'),
    totpSecret: text('totp_secret'),
    totpEnabled: integer('totp_enabled', { mode: 'boolean' }).notNull().default(false),
    avatarColor: text('avatar_color').notNull().default('#A855F7'),
    lastLoginAt: integer('last_login_at', { mode: 'timestamp_ms' }),
    lastLoginIp: text('last_login_ip'),
    failedAttempts: integer('failed_attempts').notNull().default(0),
    lockedUntil: integer('locked_until', { mode: 'timestamp_ms' }),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    ...timestamps,
  },
  (t) => ({
    usernameIdx: uniqueIndex('users_username_idx').on(t.username),
  }),
);

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    ip: text('ip').notNull(),
    userAgent: text('user_agent').notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }).notNull(),
    revoked: integer('revoked', { mode: 'boolean' }).notNull().default(false),
    ...timestamps,
  },
  (t) => ({
    tokenIdx: uniqueIndex('sessions_token_idx').on(t.tokenHash),
    userIdx: index('sessions_user_idx').on(t.userId),
    expiresIdx: index('sessions_expires_idx').on(t.expiresAt),
  }),
);

export const folders = sqliteTable(
  'folders',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    parentId: text('parent_id'),
    path: text('path').notNull().default('/'),
    color: text('color').notNull().default('#A855F7'),
    icon: text('icon').notNull().default('folder'),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
    ...timestamps,
  },
  (t) => ({
    parentIdx: index('folders_parent_idx').on(t.parentId),
    ownerIdx: index('folders_owner_idx').on(t.ownerId),
    nameIdx: index('folders_name_idx').on(t.name),
  }),
);

export const files = sqliteTable(
  'files',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    folderId: text('folder_id').references(() => folders.id, { onDelete: 'set null' }),
    size: integer('size').notNull(),
    mimeType: text('mime_type').notNull(),
    kind: text('kind', {
      enum: ['image', 'video', 'audio', 'document', 'archive', 'code', 'text', 'other'],
    })
      .notNull()
      .default('other'),
    extension: text('extension').notNull().default(''),
    hash: text('hash').notNull(),
    storagePath: text('storage_path').notNull(),
    refCount: integer('ref_count').notNull().default(1),
    thumbnailPath: text('thumbnail_path'),
    posterPath: text('poster_path'),
    hlsPath: text('hls_path'),
    width: integer('width'),
    height: integer('height'),
    duration: integer('duration'),
    isNsfw: integer('is_nsfw', { mode: 'boolean' }).notNull().default(false),
    nsfwScore: integer('nsfw_score', { mode: 'number' }),
    isStarred: integer('is_starred', { mode: 'boolean' }).notNull().default(false),
    description: text('description'),
    metadata: text('metadata', { mode: 'json' }).$type<Record<string, unknown>>(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull().default(1),
    parentFileId: text('parent_file_id'),
    downloadCount: integer('download_count').notNull().default(0),
    viewCount: integer('view_count').notNull().default(0),
    lastAccessedAt: integer('last_accessed_at', { mode: 'timestamp_ms' }),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
    ...timestamps,
  },
  (t) => ({
    folderIdx: index('files_folder_idx').on(t.folderId),
    ownerIdx: index('files_owner_idx').on(t.ownerId),
    hashIdx: index('files_hash_idx').on(t.hash),
    nameIdx: index('files_name_idx').on(t.name),
    kindIdx: index('files_kind_idx').on(t.kind),
    starIdx: index('files_star_idx').on(t.isStarred),
    deletedIdx: index('files_deleted_idx').on(t.deletedAt),
    sizeIdx: index('files_size_idx').on(t.size),
  }),
);

export const fileVersions = sqliteTable(
  'file_versions',
  {
    id: text('id').primaryKey(),
    fileId: text('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    size: integer('size').notNull(),
    hash: text('hash').notNull(),
    storagePath: text('storage_path').notNull(),
    changeNote: text('change_note'),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ...timestamps,
  },
  (t) => ({
    fileIdx: index('file_versions_file_idx').on(t.fileId),
    uniqueVer: uniqueIndex('file_versions_unique_idx').on(t.fileId, t.versionNumber),
  }),
);

export const tags = sqliteTable(
  'tags',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    color: text('color').notNull().default('#A855F7'),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ...timestamps,
  },
  (t) => ({
    nameIdx: uniqueIndex('tags_name_idx').on(t.name),
  }),
);

export const fileTags = sqliteTable(
  'file_tags',
  {
    fileId: text('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.fileId, t.tagId] }),
    fileIdx: index('file_tags_file_idx').on(t.fileId),
    tagIdx: index('file_tags_tag_idx').on(t.tagId),
  }),
);

export const shares = sqliteTable(
  'shares',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull(),
    targetType: text('target_type', { enum: ['file', 'folder'] }).notNull(),
    targetId: text('target_id').notNull(),
    passwordHash: text('password_hash'),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
    maxDownloads: integer('max_downloads'),
    downloadCount: integer('download_count').notNull().default(0),
    visitCount: integer('visit_count').notNull().default(0),
    allowDownload: integer('allow_download', { mode: 'boolean' }).notNull().default(true),
    allowPreview: integer('allow_preview', { mode: 'boolean' }).notNull().default(true),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ...timestamps,
  },
  (t) => ({
    tokenIdx: uniqueIndex('shares_token_idx').on(t.token),
    targetIdx: index('shares_target_idx').on(t.targetType, t.targetId),
  }),
);

export const activityLog = sqliteTable(
  'activity_log',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    targetType: text('target_type', {
      enum: ['file', 'folder', 'user', 'share', 'system', 'auth'],
    } as const).notNull(),
    targetId: text('target_id'),
    metadata: text('metadata', { mode: 'json' }).$type<Record<string, unknown>>(),
    ip: text('ip').notNull(),
    userAgent: text('user_agent'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => ({
    userIdx: index('activity_user_idx').on(t.userId),
    actionIdx: index('activity_action_idx').on(t.action),
    targetIdx: index('activity_target_idx').on(t.targetType, t.targetId),
    createdIdx: index('activity_created_idx').on(t.createdAt),
  }),
);

export const loginAttempts = sqliteTable(
  'login_attempts',
  {
    id: text('id').primaryKey(),
    username: text('username').notNull(),
    ip: text('ip').notNull(),
    userAgent: text('user_agent'),
    success: integer('success', { mode: 'boolean' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => ({
    usernameIdx: index('login_attempts_username_idx').on(t.username),
    ipIdx: index('login_attempts_ip_idx').on(t.ip),
    createdIdx: index('login_attempts_created_idx').on(t.createdAt),
  }),
);

// Short-lived (5 min) bearer of "password was correct, now prove your TOTP".
// Server creates this when login finds 2FA enabled; client returns its token
// together with the 6-digit code on the second step.
export const totpChallenges = sqliteTable(
  'totp_challenges',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    challengeHash: text('challenge_hash').notNull(),
    ip: text('ip').notNull(),
    userAgent: text('user_agent'),
    attempts: integer('attempts').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => ({
    userIdx: index('totp_challenges_user_idx').on(t.userId),
    expiresIdx: index('totp_challenges_expires_idx').on(t.expiresAt),
  }),
);

export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).$type<unknown>(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export const smartFolders = sqliteTable(
  'smart_folders',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    icon: text('icon').notNull().default('sparkles'),
    color: text('color').notNull().default('#A855F7'),
    rules: text('rules', { mode: 'json' }).$type<unknown[]>().notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ...timestamps,
  },
);

export const audioPlaylists = sqliteTable(
  'audio_playlists',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description'),
    coverColor: text('cover_color').notNull().default('#A855F7'),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ...timestamps,
  },
);

export const audioPlaylistItems = sqliteTable(
  'audio_playlist_items',
  {
    id: text('id').primaryKey(),
    playlistId: text('playlist_id')
      .notNull()
      .references(() => audioPlaylists.id, { onDelete: 'cascade' }),
    fileId: text('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    ...timestamps,
  },
  (t) => ({
    playlistIdx: index('audio_playlist_items_playlist_idx').on(t.playlistId, t.position),
    fileIdx: index('audio_playlist_items_file_idx').on(t.fileId),
  }),
);

export const uploadSessions = sqliteTable(
  'upload_sessions',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    filename: text('filename').notNull(),
    size: integer('size').notNull(),
    mimeType: text('mime_type').notNull(),
    folderId: text('folder_id'),
    description: text('description'),
    changeNote: text('change_note'),
    tmpPath: text('tmp_path').notNull(),
    receivedBytes: integer('received_bytes').notNull().default(0),
    receivedChunks: text('received_chunks').notNull().default('[]'),
    status: text('status', { enum: ['active', 'finalized', 'cancelled'] })
      .notNull()
      .default('active'),
    ...timestamps,
  },
  (t) => ({
    ownerIdx: index('upload_sessions_owner_idx').on(t.ownerId),
    updatedIdx: index('upload_sessions_updated_idx').on(t.updatedAt),
    statusIdx: index('upload_sessions_status_idx').on(t.status),
  }),
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Session = typeof sessions.$inferSelect;
export type Folder = typeof folders.$inferSelect;
export type NewFolder = typeof folders.$inferInsert;
export type FileRow = typeof files.$inferSelect;
export type NewFileRow = typeof files.$inferInsert;
export type FileVersion = typeof fileVersions.$inferSelect;
export type Share = typeof shares.$inferSelect;
export type Activity = typeof activityLog.$inferSelect;
export type Tag = typeof tags.$inferSelect;
export type SmartFolder = typeof smartFolders.$inferSelect;
export type AudioPlaylist = typeof audioPlaylists.$inferSelect;
export type AudioPlaylistItem = typeof audioPlaylistItems.$inferSelect;
export type UploadSession = typeof uploadSessions.$inferSelect;
export type NewUploadSession = typeof uploadSessions.$inferInsert;
