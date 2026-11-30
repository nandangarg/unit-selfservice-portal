CREATE TABLE `data_corrections` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`field` text NOT NULL,
	`proposed_value` text NOT NULL,
	`hr_value` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`comment` text,
	`proposed_by` text NOT NULL,
	`proposed_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`decided_by` text,
	`decided_at` text,
	`decision_note` text,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`proposed_by`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`decided_by`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `data_corrections_status_idx` ON `data_corrections` (`status`);--> statement-breakpoint
CREATE INDEX `data_corrections_emp_idx` ON `data_corrections` (`employee_id`);--> statement-breakpoint
CREATE TABLE `data_validations` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`status` text NOT NULL,
	`comment` text,
	`validated_by` text NOT NULL,
	`validated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`validated_by`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `data_validations_emp_idx` ON `data_validations` (`employee_id`);--> statement-breakpoint
CREATE TABLE `delivery_scopes` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`scope_type` text NOT NULL,
	`scope_id` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `delivery_scopes_uq` ON `delivery_scopes` (`employee_id`,`scope_type`,`scope_id`);--> statement-breakpoint
CREATE INDEX `delivery_scopes_scope_idx` ON `delivery_scopes` (`scope_type`,`scope_id`);--> statement-breakpoint
ALTER TABLE `assignments` ADD `source` text DEFAULT 'hr' NOT NULL;--> statement-breakpoint
ALTER TABLE `reporting_lines` ADD `source` text DEFAULT 'hr' NOT NULL;