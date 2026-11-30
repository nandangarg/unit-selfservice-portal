CREATE TABLE `attendance_days` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`work_date` text NOT NULL,
	`wfo_hours` real,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `attendance_days_emp_date_idx` ON `attendance_days` (`employee_id`,`work_date`);--> statement-breakpoint
CREATE TABLE `employee_profiles` (
	`employee_id` text PRIMARY KEY NOT NULL,
	`phone` text,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_by` text NOT NULL,
	`sync_batch_id` text,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sync_batch_id`) REFERENCES `sync_batches`(`batch_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `timesheet_days` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`work_date` text NOT NULL,
	`day_type` text,
	`unity_hours` real,
	`client_hours` real,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `timesheet_days_emp_date_idx` ON `timesheet_days` (`employee_id`,`work_date`);--> statement-breakpoint
ALTER TABLE `employees` ADD `base_location` text;--> statement-breakpoint
ALTER TABLE `employees` ADD `work_location` text;--> statement-breakpoint
ALTER TABLE `employees` ADD `billing_type` text;