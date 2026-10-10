-- Core documents (4.3): memory_document + memory_document_version replace 2.7's memory table.
-- The unique index and the move were fixed and written by hand: drizzle-kit writes expression indexes wrong.

CREATE TABLE `memory_document` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`agent_id` text,
	`path` text NOT NULL,
	`content` text NOT NULL,
	`version` integer NOT NULL,
	`deleted_at` integer,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agent_id`) REFERENCES `agent`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `memory_document_path` ON `memory_document` (`user_id`, coalesce(`agent_id`, ''), `path`);--> statement-breakpoint
CREATE INDEX `memory_document_agent_id` ON `memory_document` (`agent_id`);--> statement-breakpoint
CREATE TABLE `memory_document_version` (
	`document_id` integer NOT NULL,
	`version` integer NOT NULL,
	`operation` text NOT NULL,
	`path` text NOT NULL,
	`content` text,
	`patch` text,
	`agent_id` text,
	`run_id` text,
	`reason` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`document_id`, `version`),
	FOREIGN KEY (`document_id`) REFERENCES `memory_document`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
-- 2.7's documents become each agent's private documents: "user.md" → /memories/agent/user.md,
-- created by you as version 1.
INSERT INTO `memory_document` (`user_id`, `agent_id`, `path`, `content`, `version`, `updated_at`)
SELECT `agent`.`user_id`, `memory`.`agent_id`, '/memories/agent/' || `memory`.`name`, `memory`.`content`, 1, `memory`.`updated_at`
FROM `memory` JOIN `agent` ON `agent`.`id` = `memory`.`agent_id`;
--> statement-breakpoint
INSERT INTO `memory_document_version` (`document_id`, `version`, `operation`, `path`, `content`, `reason`, `created_at`)
SELECT `id`, 1, 'create', `path`, `content`, 'Moved from the agent''s memory', `updated_at` FROM `memory_document`;
--> statement-breakpoint
DROP TABLE `memory`;
