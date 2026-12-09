ALTER TABLE `push_subscriptions` ADD `endpointHash` varchar(64) NULL;--> statement-breakpoint
UPDATE `push_subscriptions` SET `endpointHash` = SHA2(`endpoint`, 256) WHERE `endpointHash` IS NULL;--> statement-breakpoint
ALTER TABLE `push_subscriptions` MODIFY `endpointHash` varchar(64) NOT NULL;--> statement-breakpoint
ALTER TABLE `push_subscriptions` ADD CONSTRAINT `push_subscriptions_endpoint_hash_uidx` UNIQUE(`endpointHash`);
