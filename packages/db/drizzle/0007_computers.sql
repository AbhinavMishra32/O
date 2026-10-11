CREATE TABLE `computer` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`os` text,
	`provider` text,
	`machine_id` text,
	`token_hash` text,
	`device_id` text,
	`policy` text,
	`last_seen_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `computer_user_id` ON `computer` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `computer_one_cloud` ON `computer` (`user_id`) WHERE kind = 'cloud';--> statement-breakpoint
CREATE UNIQUE INDEX `computer_user_device` ON `computer` (`user_id`,`device_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `computer_token_hash` ON `computer` (`token_hash`);