CREATE TABLE `rule_updates` (
	`id` text PRIMARY KEY NOT NULL,
	`guest_id` text NOT NULL,
	`quiz_id` text NOT NULL,
	`from_quiz_id` text NOT NULL,
	`changes` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`quiz_id`) REFERENCES `quizzes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`from_quiz_id`) REFERENCES `quizzes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rule_updates_guest_id_quiz_id_unique` ON `rule_updates` (`guest_id`,`quiz_id`);