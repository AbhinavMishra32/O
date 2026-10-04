-- Agents become definitions (name, description, instructions, model), and get a memory store.
-- Written by hand: drizzle-kit can't tell a renamed column from a new one without asking.

-- The fixed SOUL.md / USER.md / MEMORY.md files are gone.
DROP TABLE `agent_file`;
--> statement-breakpoint
-- "job" was really the agent's description.
ALTER TABLE `agent` RENAME COLUMN `job` TO `description`;
--> statement-breakpoint
-- Status belongs to runs (Phase 3), not to the agent.
ALTER TABLE `agent` DROP COLUMN `status`;
--> statement-breakpoint
ALTER TABLE `agent` ADD `instructions` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE TABLE `memory` (
	`agent_id` text NOT NULL,
	`name` text NOT NULL,
	`content` text NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`agent_id`, `name`),
	FOREIGN KEY (`agent_id`) REFERENCES `agent`(`id`) ON UPDATE no action ON DELETE cascade
);
