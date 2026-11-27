CREATE TABLE `ai_achievements` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`impact` text,
	`achieved_on` text,
	`status` text DEFAULT 'submitted' NOT NULL,
	`sync_batch_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sync_batch_id`) REFERENCES `sync_batches`(`batch_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ai_emp_idx` ON `ai_achievements` (`employee_id`);--> statement-breakpoint
CREATE TABLE `assignments` (
	`employee_id` text NOT NULL,
	`project_id` text NOT NULL,
	`role` text,
	`start_date` text,
	`end_date` text,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`project_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `assignments_emp_proj_start_uq` ON `assignments` (`employee_id`,`project_id`,`start_date`);--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`entity` text NOT NULL,
	`entity_id` text,
	`detail_json` text,
	`ip` text,
	`at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_actor_idx` ON `audit_log` (`actor_id`);--> statement-breakpoint
CREATE INDEX `audit_at_idx` ON `audit_log` (`at`);--> statement-breakpoint
CREATE TABLE `employees` (
	`employee_id` text PRIMARY KEY NOT NULL,
	`canonical_name` text NOT NULL,
	`email` text NOT NULL,
	`designation` text,
	`du` text,
	`account` text,
	`status` text DEFAULT 'active' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `employees_email_uq` ON `employees` (`email`);--> statement-breakpoint
CREATE TABLE `form_definitions` (
	`form_id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`kind` text NOT NULL,
	`fields_json` text NOT NULL,
	`requires_approval` integer DEFAULT false NOT NULL,
	`is_open` integer DEFAULT true NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `form_submissions` (
	`id` text PRIMARY KEY NOT NULL,
	`form_id` text NOT NULL,
	`employee_id` text NOT NULL,
	`payload_json` text NOT NULL,
	`status` text DEFAULT 'submitted' NOT NULL,
	`approver_id` text,
	`decided_at` text,
	`sync_batch_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`form_id`) REFERENCES `form_definitions`(`form_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`approver_id`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sync_batch_id`) REFERENCES `sync_batches`(`batch_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `form_sub_form_idx` ON `form_submissions` (`form_id`);--> statement-breakpoint
CREATE INDEX `form_sub_emp_idx` ON `form_submissions` (`employee_id`);--> statement-breakpoint
CREATE INDEX `form_sub_status_idx` ON `form_submissions` (`status`);--> statement-breakpoint
CREATE TABLE `learning_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`title` text NOT NULL,
	`provider` text,
	`completed_on` text,
	`hours` real,
	`notes` text,
	`status` text DEFAULT 'submitted' NOT NULL,
	`sync_batch_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sync_batch_id`) REFERENCES `sync_batches`(`batch_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `learning_emp_idx` ON `learning_entries` (`employee_id`);--> statement-breakpoint
CREATE TABLE `projects` (
	`project_id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`account` text,
	`status` text DEFAULT 'active' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `reporting_lines` (
	`employee_id` text NOT NULL,
	`manager_id` text,
	`lead_id` text,
	`effective_from` text NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`manager_id`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`lead_id`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reporting_lines_emp_from_uq` ON `reporting_lines` (`employee_id`,`effective_from`);--> statement-breakpoint
CREATE INDEX `reporting_lines_manager_idx` ON `reporting_lines` (`manager_id`);--> statement-breakpoint
CREATE INDEX `reporting_lines_lead_idx` ON `reporting_lines` (`lead_id`);--> statement-breakpoint
CREATE TABLE `sync_batches` (
	`batch_id` text PRIMARY KEY NOT NULL,
	`direction` text NOT NULL,
	`started_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`completed_at` text,
	`row_count` integer
);
--> statement-breakpoint
CREATE TABLE `task_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`project_id` text NOT NULL,
	`work_date` text NOT NULL,
	`description` text NOT NULL,
	`hours` real NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`external_ref` text,
	`status` text DEFAULT 'submitted' NOT NULL,
	`sync_batch_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`project_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sync_batch_id`) REFERENCES `sync_batches`(`batch_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "task_hours_range" CHECK("task_entries"."hours" > 0 AND "task_entries"."hours" <= 24)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `task_entries_source_ref_uq` ON `task_entries` (`source`,`external_ref`);--> statement-breakpoint
CREATE INDEX `task_entries_emp_date_idx` ON `task_entries` (`employee_id`,`work_date`);--> statement-breakpoint
CREATE INDEX `task_entries_status_idx` ON `task_entries` (`status`);--> statement-breakpoint
CREATE TABLE `user_roles` (
	`employee_id` text PRIMARY KEY NOT NULL,
	`role` text NOT NULL,
	`granted_by` text NOT NULL,
	`granted_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`employee_id`) ON UPDATE no action ON DELETE no action
);
