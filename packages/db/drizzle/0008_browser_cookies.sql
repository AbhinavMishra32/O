CREATE TABLE `browser_cookies` (
	`user_id` text PRIMARY KEY NOT NULL,
	`cookies` text NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
