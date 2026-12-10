CREATE TABLE `data_savepoints` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(255) NOT NULL,
	`note` text,
	`snapshotData` json NOT NULL,
	`createdBy` varchar(255),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `data_savepoints_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `band_members` ADD `isDeleted` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `band_members` ADD `deletedAt` timestamp;--> statement-breakpoint
ALTER TABLE `band_members` ADD `deletedBy` varchar(255);--> statement-breakpoint
CREATE INDEX `data_savepoints_created_at_idx` ON `data_savepoints` (`createdAt`);