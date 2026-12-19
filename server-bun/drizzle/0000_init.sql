CREATE TABLE `audit_logs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`actor_id` int NOT NULL,
	`action` varchar(20) NOT NULL,
	`entity_type` varchar(40) NOT NULL,
	`entity_id` int NOT NULL,
	`old_value` text,
	`new_value` text,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `audit_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `branch_divisions` (
	`branch_id` int NOT NULL,
	`division_id` int NOT NULL,
	`is_primary` int NOT NULL DEFAULT 0,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `branch_divisions_branch_id_division_id_pk` PRIMARY KEY(`branch_id`,`division_id`)
);
--> statement-breakpoint
CREATE TABLE `branch_regions` (
	`branch_id` int NOT NULL,
	`region_id` int NOT NULL,
	CONSTRAINT `branch_regions_branch_id_region_id_pk` PRIMARY KEY(`branch_id`,`region_id`)
);
--> statement-breakpoint
CREATE TABLE `branches` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(120) NOT NULL,
	`code` varchar(20),
	`address` varchar(200),
	`city` varchar(80),
	`region_id` int NOT NULL,
	`is_active` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `branches_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `brands` (
	`id` int AUTO_INCREMENT NOT NULL,
	`principal_id` int NOT NULL,
	`name` varchar(120) NOT NULL,
	`is_active` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `brands_id` PRIMARY KEY(`id`),
	CONSTRAINT `idx_brands_principal_name` UNIQUE(`principal_id`,`name`)
);
--> statement-breakpoint
CREATE TABLE `criteria_definitions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`label` varchar(120) NOT NULL,
	`target_unit` varchar(20),
	`formula` text,
	`sort_order` int NOT NULL DEFAULT 0,
	`active` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `criteria_definitions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `divisions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(120) NOT NULL,
	`code` varchar(20),
	`color` varchar(10),
	`is_active` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `divisions_id` PRIMARY KEY(`id`),
	CONSTRAINT `idx_divisions_name` UNIQUE(`name`),
	CONSTRAINT `idx_divisions_code` UNIQUE(`code`)
);
--> statement-breakpoint
CREATE TABLE `document_criteria_rows` (
	`id` int AUTO_INCREMENT NOT NULL,
	`document_id` int NOT NULL,
	`criteria_id` int NOT NULL,
	`label` varchar(120) NOT NULL,
	`target_unit` varchar(20),
	`formula` text,
	`target_value` double,
	`achievement_value` double,
	`percentage` double,
	`percentage_value` double,
	`status` varchar(20),
	`incentive_amount` double,
	`sort_order` int NOT NULL DEFAULT 0,
	CONSTRAINT `document_criteria_rows_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `document_formats` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(120) NOT NULL,
	`version` varchar(20),
	`active` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `document_formats_id` PRIMARY KEY(`id`),
	CONSTRAINT `idx_document_formats_name` UNIQUE(`name`)
);
--> statement-breakpoint
CREATE TABLE `golongan_rows` (
	`id` int AUTO_INCREMENT NOT NULL,
	`document_id` int NOT NULL,
	`label` varchar(120),
	`parent_id` int,
	`principal_id` int,
	`brand_id` int,
	`target` double,
	`achievement` double,
	`sort_order` int NOT NULL DEFAULT 0,
	`is_group` int NOT NULL DEFAULT 0,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `golongan_rows_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `incentive_documents` (
	`id` int AUTO_INCREMENT NOT NULL,
	`owner_id` int NOT NULL,
	`format_id` int,
	`division_id` int,
	`salesman` varchar(120),
	`salesman_position_id` int,
	`product` varchar(120),
	`period` varchar(7),
	`status` varchar(10) NOT NULL DEFAULT 'Draft',
	`wilayah` varchar(120),
	`insentif_total` double,
	`kwitansi` text,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`divisi` varchar(120),
	`period_end` varchar(7),
	`doc_kind` varchar(10) NOT NULL DEFAULT 'sales',
	`position_id` int,
	CONSTRAINT `incentive_documents_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `position_branches` (
	`position_id` int NOT NULL,
	`branch_id` int NOT NULL,
	CONSTRAINT `position_branches_position_id_branch_id_pk` PRIMARY KEY(`position_id`,`branch_id`)
);
--> statement-breakpoint
CREATE TABLE `position_criteria` (
	`position_id` int NOT NULL,
	`criteria_id` int NOT NULL,
	CONSTRAINT `position_criteria_position_id_criteria_id_pk` PRIMARY KEY(`position_id`,`criteria_id`)
);
--> statement-breakpoint
CREATE TABLE `positions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(120) NOT NULL,
	`sales_code` varchar(20),
	`position_type` varchar(10) NOT NULL,
	`join_date` varchar(10),
	`parent_position_id` int,
	`branch_id` int,
	`active` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `positions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `principals` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(120) NOT NULL,
	`code` varchar(20),
	`address` varchar(200),
	`division_id` int,
	`is_active` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `principals_id` PRIMARY KEY(`id`),
	CONSTRAINT `idx_principals_name` UNIQUE(`name`)
);
--> statement-breakpoint
CREATE TABLE `regions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(120) NOT NULL,
	`is_active` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `regions_id` PRIMARY KEY(`id`),
	CONSTRAINT `idx_regions_name` UNIQUE(`name`)
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`token_hash` varchar(64) NOT NULL,
	`user_id` int NOT NULL,
	`expires_at` datetime NOT NULL,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `sessions_id` PRIMARY KEY(`id`),
	CONSTRAINT `idx_sessions_token_hash` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `user_branches` (
	`user_id` int NOT NULL,
	`branch_id` int NOT NULL,
	CONSTRAINT `user_branches_user_id_branch_id_pk` PRIMARY KEY(`user_id`,`branch_id`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` int AUTO_INCREMENT NOT NULL,
	`username` varchar(80) NOT NULL,
	`password_hash` varchar(255) NOT NULL,
	`role` varchar(20) NOT NULL,
	`parent_id` int,
	`created_by` int,
	`sales_code` varchar(20),
	`position_id` int,
	`avatar_key` varchar(20),
	`avatar_color` varchar(10),
	`active` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `idx_users_username` UNIQUE(`username`)
);
--> statement-breakpoint
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_actor_id_users_id_fk` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `branch_divisions` ADD CONSTRAINT `branch_divisions_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `branch_divisions` ADD CONSTRAINT `branch_divisions_division_id_divisions_id_fk` FOREIGN KEY (`division_id`) REFERENCES `divisions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `branch_regions` ADD CONSTRAINT `branch_regions_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `branch_regions` ADD CONSTRAINT `branch_regions_region_id_regions_id_fk` FOREIGN KEY (`region_id`) REFERENCES `regions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `branches` ADD CONSTRAINT `branches_region_id_regions_id_fk` FOREIGN KEY (`region_id`) REFERENCES `regions`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `brands` ADD CONSTRAINT `brands_principal_id_principals_id_fk` FOREIGN KEY (`principal_id`) REFERENCES `principals`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `document_criteria_rows` ADD CONSTRAINT `document_criteria_rows_document_id_incentive_documents_id_fk` FOREIGN KEY (`document_id`) REFERENCES `incentive_documents`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `document_criteria_rows` ADD CONSTRAINT `document_criteria_rows_criteria_id_criteria_definitions_id_fk` FOREIGN KEY (`criteria_id`) REFERENCES `criteria_definitions`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `golongan_rows` ADD CONSTRAINT `golongan_rows_document_id_incentive_documents_id_fk` FOREIGN KEY (`document_id`) REFERENCES `incentive_documents`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `golongan_rows` ADD CONSTRAINT `golongan_rows_parent_id_golongan_rows_id_fk` FOREIGN KEY (`parent_id`) REFERENCES `golongan_rows`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `golongan_rows` ADD CONSTRAINT `golongan_rows_principal_id_principals_id_fk` FOREIGN KEY (`principal_id`) REFERENCES `principals`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `golongan_rows` ADD CONSTRAINT `golongan_rows_brand_id_brands_id_fk` FOREIGN KEY (`brand_id`) REFERENCES `brands`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `incentive_documents` ADD CONSTRAINT `incentive_documents_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `incentive_documents` ADD CONSTRAINT `incentive_documents_format_id_document_formats_id_fk` FOREIGN KEY (`format_id`) REFERENCES `document_formats`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `incentive_documents` ADD CONSTRAINT `incentive_documents_division_id_divisions_id_fk` FOREIGN KEY (`division_id`) REFERENCES `divisions`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `incentive_documents` ADD CONSTRAINT `incentive_documents_salesman_position_id_positions_id_fk` FOREIGN KEY (`salesman_position_id`) REFERENCES `positions`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `incentive_documents` ADD CONSTRAINT `incentive_documents_position_id_positions_id_fk` FOREIGN KEY (`position_id`) REFERENCES `positions`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `position_branches` ADD CONSTRAINT `position_branches_position_id_positions_id_fk` FOREIGN KEY (`position_id`) REFERENCES `positions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `position_branches` ADD CONSTRAINT `position_branches_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `position_criteria` ADD CONSTRAINT `position_criteria_position_id_positions_id_fk` FOREIGN KEY (`position_id`) REFERENCES `positions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `position_criteria` ADD CONSTRAINT `position_criteria_criteria_id_criteria_definitions_id_fk` FOREIGN KEY (`criteria_id`) REFERENCES `criteria_definitions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `positions` ADD CONSTRAINT `positions_parent_position_id_positions_id_fk` FOREIGN KEY (`parent_position_id`) REFERENCES `positions`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `positions` ADD CONSTRAINT `positions_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `principals` ADD CONSTRAINT `principals_division_id_divisions_id_fk` FOREIGN KEY (`division_id`) REFERENCES `divisions`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_branches` ADD CONSTRAINT `user_branches_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_branches` ADD CONSTRAINT `user_branches_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `users` ADD CONSTRAINT `users_parent_id_users_id_fk` FOREIGN KEY (`parent_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `users` ADD CONSTRAINT `users_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `users` ADD CONSTRAINT `users_position_id_positions_id_fk` FOREIGN KEY (`position_id`) REFERENCES `positions`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_audit_logs_entity` ON `audit_logs` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `idx_branch_divisions_branch` ON `branch_divisions` (`branch_id`);--> statement-breakpoint
CREATE INDEX `idx_branch_divisions_division` ON `branch_divisions` (`division_id`);--> statement-breakpoint
CREATE INDEX `idx_branch_regions_branch` ON `branch_regions` (`branch_id`);--> statement-breakpoint
CREATE INDEX `idx_branch_regions_region` ON `branch_regions` (`region_id`);--> statement-breakpoint
CREATE INDEX `idx_branches_region` ON `branches` (`region_id`);--> statement-breakpoint
CREATE INDEX `idx_document_criteria_rows_document_id` ON `document_criteria_rows` (`document_id`);--> statement-breakpoint
CREATE INDEX `idx_golongan_rows_document_id` ON `golongan_rows` (`document_id`);--> statement-breakpoint
CREATE INDEX `idx_golongan_rows_parent_id` ON `golongan_rows` (`parent_id`);--> statement-breakpoint
CREATE INDEX `idx_doc_sales_period` ON `incentive_documents` (`salesman`,`period`);--> statement-breakpoint
CREATE INDEX `idx_doc_spv_period` ON `incentive_documents` (`position_id`,`period`,`period_end`);--> statement-breakpoint
CREATE INDEX `idx_documents_owner` ON `incentive_documents` (`owner_id`);--> statement-breakpoint
CREATE INDEX `idx_position_branches_position` ON `position_branches` (`position_id`);--> statement-breakpoint
CREATE INDEX `idx_position_branches_branch` ON `position_branches` (`branch_id`);--> statement-breakpoint
CREATE INDEX `idx_position_criteria_position` ON `position_criteria` (`position_id`);--> statement-breakpoint
CREATE INDEX `idx_position_criteria_criteria` ON `position_criteria` (`criteria_id`);--> statement-breakpoint
CREATE INDEX `idx_positions_parent` ON `positions` (`parent_position_id`);--> statement-breakpoint
CREATE INDEX `idx_positions_branch` ON `positions` (`branch_id`);--> statement-breakpoint
CREATE INDEX `idx_sessions_user_id` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_sessions_expires_at` ON `sessions` (`expires_at`);--> statement-breakpoint
CREATE INDEX `idx_user_branches_user` ON `user_branches` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_user_branches_branch` ON `user_branches` (`branch_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_doc_kind_salesman_period` ON `incentive_documents` (`doc_kind`,`salesman`,`period`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_doc_kind_salesman_pos_period` ON `incentive_documents` (`doc_kind`,`salesman_position_id`,`period`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_doc_spv_range` ON `incentive_documents` (`doc_kind`,`position_id`,`period`,`period_end`);--> statement-breakpoint
CREATE TABLE `login_logs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int,
	`username` varchar(80) NOT NULL,
	`ip` varchar(64),
	`success` tinyint NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `login_logs_id` PRIMARY KEY(`id`),
	CONSTRAINT `login_logs_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null,
	CONSTRAINT `idx_login_logs_created` INDEX(`created_at`)
);--> statement-breakpoint
