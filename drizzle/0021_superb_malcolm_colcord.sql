CREATE TABLE `band_role_permissions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`bandId` int NOT NULL,
	`role` enum('vice_admin','member') NOT NULL,
	`permissionKey` varchar(80) NOT NULL,
	`enabled` int NOT NULL DEFAULT 1,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `band_role_permissions_id` PRIMARY KEY(`id`),
	CONSTRAINT `band_role_permissions_band_role_key_idx` UNIQUE(`bandId`,`role`,`permissionKey`)
);
--> statement-breakpoint
CREATE INDEX `band_role_permissions_band_idx` ON `band_role_permissions` (`bandId`);