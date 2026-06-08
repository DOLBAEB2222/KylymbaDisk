CREATE TABLE IF NOT EXISTS `totp_challenges` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `challenge_hash` text NOT NULL,
  `ip` text NOT NULL,
  `user_agent` text,
  `attempts` integer NOT NULL DEFAULT 0,
  `created_at` integer NOT NULL DEFAULT (unixepoch() * 1000),
  `expires_at` integer NOT NULL
);
CREATE INDEX IF NOT EXISTS `totp_challenges_user_idx` ON `totp_challenges` (`user_id`);
CREATE INDEX IF NOT EXISTS `totp_challenges_expires_idx` ON `totp_challenges` (`expires_at`);
