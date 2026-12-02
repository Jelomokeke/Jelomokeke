CREATE TABLE `academic_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`name` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `allocations` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`payment_id` text,
	`credit_id` text,
	`invoice_id` text NOT NULL,
	`invoice_line_id` text NOT NULL,
	`student_id` text NOT NULL,
	`amount_kobo` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`reversed_at` text,
	`reversal_reason` text
);
--> statement-breakpoint
CREATE INDEX `allocations_payment_idx` ON `allocations` (`payment_id`);--> statement-breakpoint
CREATE INDEX `allocations_invoice_idx` ON `allocations` (`invoice_id`);--> statement-breakpoint
CREATE INDEX `allocations_student_idx` ON `allocations` (`student_id`);--> statement-breakpoint
CREATE TABLE `audit_events` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text,
	`actor_id` text,
	`actor_name` text,
	`action` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text,
	`summary` text NOT NULL,
	`before` text,
	`after` text,
	`ip` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_school_date_idx` ON `audit_events` (`school_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `audit_entity_idx` ON `audit_events` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE TABLE `auth_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`active_school_id` text,
	`expires_at` text NOT NULL,
	`user_agent` text,
	`ip` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `auth_sessions_user_idx` ON `auth_sessions` (`user_id`);--> statement-breakpoint
CREATE TABLE `budgets` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`term_id` text NOT NULL,
	`category_id` text NOT NULL,
	`amount_kobo` integer DEFAULT 0 NOT NULL,
	`notes` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `budgets_term_cat_uq` ON `budgets` (`term_id`,`category_id`);--> statement-breakpoint
CREATE TABLE `campuses` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`name` text NOT NULL,
	`address` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `carry_forwards` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`rollover_id` text NOT NULL,
	`student_id` text NOT NULL,
	`household_id` text NOT NULL,
	`from_term_id` text NOT NULL,
	`to_term_id` text NOT NULL,
	`type` text NOT NULL,
	`amount_kobo` integer DEFAULT 0 NOT NULL,
	`source_invoice_id` text,
	`source_payment_id` text,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `carry_forwards_uq` ON `carry_forwards` (`student_id`,`from_term_id`,`to_term_id`,`type`,`rollover_id`);--> statement-breakpoint
CREATE TABLE `class_levels` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`name` text NOT NULL,
	`short_name` text NOT NULL,
	`section` text NOT NULL,
	`order` integer NOT NULL,
	`next_level_id` text,
	`is_final` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `classes` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`level_id` text NOT NULL,
	`arm` text DEFAULT 'A' NOT NULL,
	`name` text NOT NULL,
	`campus_id` text,
	`teacher_name` text,
	`capacity` integer DEFAULT 25 NOT NULL,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE INDEX `classes_school_idx` ON `classes` (`school_id`);--> statement-breakpoint
CREATE TABLE `copilot_feedback` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`user_id` text NOT NULL,
	`question` text NOT NULL,
	`intent` text,
	`rating` text NOT NULL,
	`comment` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `credits` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`household_id` text NOT NULL,
	`student_id` text,
	`source_type` text NOT NULL,
	`source_term_id` text,
	`source_ref` text,
	`amount_kobo` integer DEFAULT 0 NOT NULL,
	`used_kobo` integer DEFAULT 0 NOT NULL,
	`reason` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `discount_schemes` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`value_type` text NOT NULL,
	`value` integer NOT NULL,
	`category_ids` text DEFAULT '[]' NOT NULL,
	`stackable` integer DEFAULT false NOT NULL,
	`priority` integer DEFAULT 10 NOT NULL,
	`max_beneficiaries` integer,
	`sponsor` text,
	`effective_from` text,
	`effective_to` text,
	`requires_approval` integer DEFAULT false NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`description` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `expense_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`name` text NOT NULL,
	`approval_threshold_kobo` integer,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `expenses` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`number` text NOT NULL,
	`date` text NOT NULL,
	`payee` text NOT NULL,
	`category_id` text NOT NULL,
	`description` text NOT NULL,
	`amount_kobo` integer DEFAULT 0 NOT NULL,
	`method` text DEFAULT 'bank_transfer' NOT NULL,
	`campus_id` text,
	`term_id` text,
	`status` text DEFAULT 'submitted' NOT NULL,
	`splits` text,
	`recurring` text DEFAULT 'none' NOT NULL,
	`attachment_name` text,
	`attachment_path` text,
	`recorded_by` text,
	`recorded_by_name` text,
	`approved_by` text,
	`approved_by_name` text,
	`approved_at` text,
	`paid_at` text,
	`payment_reference` text,
	`rejection_reason` text,
	`reversal_reason` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `expenses_number_uq` ON `expenses` (`school_id`,`number`);--> statement-breakpoint
CREATE INDEX `expenses_date_idx` ON `expenses` (`school_id`,`date`);--> statement-breakpoint
CREATE TABLE `fee_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`priority` integer DEFAULT 50 NOT NULL,
	`discountable` integer DEFAULT true NOT NULL,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `fee_template_items` (
	`id` text PRIMARY KEY NOT NULL,
	`template_id` text NOT NULL,
	`school_id` text NOT NULL,
	`category_id` text NOT NULL,
	`label` text NOT NULL,
	`amount_kobo` integer DEFAULT 0 NOT NULL,
	`is_optional` integer DEFAULT false NOT NULL,
	`rule` text DEFAULT 'fixed' NOT NULL,
	`default_quantity` integer DEFAULT 1 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `fee_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`term_id` text NOT NULL,
	`level_id` text NOT NULL,
	`name` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `fee_templates_term_level_uq` ON `fee_templates` (`term_id`,`level_id`);--> statement-breakpoint
CREATE TABLE `guardians` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`household_id` text NOT NULL,
	`title` text,
	`first_name` text NOT NULL,
	`last_name` text NOT NULL,
	`relationship` text DEFAULT 'Parent' NOT NULL,
	`phone` text,
	`whatsapp` text,
	`email` text,
	`occupation` text,
	`preferred_channel` text DEFAULT 'whatsapp' NOT NULL,
	`is_billing_contact` integer DEFAULT false NOT NULL,
	`can_pickup` integer DEFAULT true NOT NULL,
	`is_emergency_contact` integer DEFAULT false NOT NULL,
	`opt_out_non_essential` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `guardians_household_idx` ON `guardians` (`household_id`);--> statement-breakpoint
CREATE TABLE `households` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`address` text,
	`notes` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `households_code_uq` ON `households` (`school_id`,`code`);--> statement-breakpoint
CREATE TABLE `import_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`type` text NOT NULL,
	`filename` text NOT NULL,
	`status` text DEFAULT 'uploaded' NOT NULL,
	`headers` text NOT NULL,
	`mapping` text DEFAULT '{}' NOT NULL,
	`rows` text NOT NULL,
	`result` text,
	`uploaded_by` text,
	`uploaded_by_name` text,
	`committed_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `inventory_items` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`variant` text,
	`size` text,
	`sku` text NOT NULL,
	`price_kobo` integer DEFAULT 0 NOT NULL,
	`cost_kobo` integer DEFAULT 0 NOT NULL,
	`reorder_level` integer DEFAULT 5 NOT NULL,
	`quantity` integer DEFAULT 0 NOT NULL,
	`replacement_months` integer,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `invoice_adjustments` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`number` text NOT NULL,
	`invoice_id` text NOT NULL,
	`invoice_line_id` text,
	`type` text NOT NULL,
	`amount_kobo` integer DEFAULT 0 NOT NULL,
	`reason` text NOT NULL,
	`created_by` text NOT NULL,
	`created_by_name` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `invoice_adjustments_invoice_idx` ON `invoice_adjustments` (`invoice_id`);--> statement-breakpoint
CREATE TABLE `invoice_discounts` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`invoice_id` text NOT NULL,
	`invoice_line_id` text NOT NULL,
	`student_discount_id` text,
	`scheme_id` text,
	`scheme_name` text NOT NULL,
	`amount_kobo` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `invoice_discounts_invoice_idx` ON `invoice_discounts` (`invoice_id`);--> statement-breakpoint
CREATE TABLE `invoice_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`invoice_id` text NOT NULL,
	`category_id` text,
	`kind` text DEFAULT 'fee' NOT NULL,
	`description` text NOT NULL,
	`quantity` integer DEFAULT 1 NOT NULL,
	`unit_kobo` integer DEFAULT 0 NOT NULL,
	`amount_kobo` integer DEFAULT 0 NOT NULL,
	`discount_kobo` integer DEFAULT 0 NOT NULL,
	`credit_note_kobo` integer DEFAULT 0 NOT NULL,
	`net_kobo` integer DEFAULT 0 NOT NULL,
	`paid_kobo` integer DEFAULT 0 NOT NULL,
	`priority` integer DEFAULT 50 NOT NULL,
	`service_subscription_id` text,
	`inventory_item_id` text,
	`sort_order` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `invoice_lines_invoice_idx` ON `invoice_lines` (`invoice_id`);--> statement-breakpoint
CREATE TABLE `invoices` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`number` text,
	`student_id` text NOT NULL,
	`household_id` text NOT NULL,
	`term_id` text NOT NULL,
	`kind` text DEFAULT 'term' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`issue_date` text,
	`due_date` text NOT NULL,
	`gross_kobo` integer DEFAULT 0 NOT NULL,
	`discount_kobo` integer DEFAULT 0 NOT NULL,
	`adjustment_kobo` integer DEFAULT 0 NOT NULL,
	`total_kobo` integer DEFAULT 0 NOT NULL,
	`paid_kobo` integer DEFAULT 0 NOT NULL,
	`balance_kobo` integer DEFAULT 0 NOT NULL,
	`arrears_bf_kobo` integer DEFAULT 0 NOT NULL,
	`snapshot` text,
	`batch_id` text,
	`dispute_note` text,
	`cancel_reason` text,
	`created_by` text,
	`published_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_number_uq` ON `invoices` (`school_id`,`number`);--> statement-breakpoint
CREATE INDEX `invoices_student_idx` ON `invoices` (`student_id`);--> statement-breakpoint
CREATE INDEX `invoices_term_idx` ON `invoices` (`school_id`,`term_id`);--> statement-breakpoint
CREATE INDEX `invoices_household_idx` ON `invoices` (`household_id`);--> statement-breakpoint
CREATE TABLE `memberships` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`school_id` text NOT NULL,
	`roles` text NOT NULL,
	`assigned_class_ids` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`title` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `memberships_user_school_uq` ON `memberships` (`user_id`,`school_id`);--> statement-breakpoint
CREATE TABLE `message_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`name` text NOT NULL,
	`purpose` text NOT NULL,
	`essential` integer DEFAULT true NOT NULL,
	`body` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `messages` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`batch_id` text,
	`template_id` text,
	`purpose` text NOT NULL,
	`guardian_id` text,
	`household_id` text,
	`student_id` text,
	`channel` text NOT NULL,
	`recipient` text NOT NULL,
	`recipient_name` text,
	`content` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`status_reason` text,
	`created_by` text,
	`created_by_name` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `messages_household_idx` ON `messages` (`household_id`);--> statement-breakpoint
CREATE INDEX `messages_school_date_idx` ON `messages` (`school_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`roles` text NOT NULL,
	`type` text NOT NULL,
	`severity` text DEFAULT 'info' NOT NULL,
	`title` text NOT NULL,
	`body` text,
	`link` text,
	`dedupe_key` text,
	`read_by` text DEFAULT '[]' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_dedupe_uq` ON `notifications` (`school_id`,`dedupe_key`);--> statement-breakpoint
CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`receipt_no` text NOT NULL,
	`household_id` text NOT NULL,
	`amount_kobo` integer DEFAULT 0 NOT NULL,
	`currency` text DEFAULT 'NGN' NOT NULL,
	`method` text NOT NULL,
	`reference` text,
	`payer_name` text,
	`payer_phone` text,
	`transaction_date` text NOT NULL,
	`received_at` text NOT NULL,
	`received_by` text,
	`received_by_name` text,
	`campus_id` text,
	`notes` text,
	`status` text DEFAULT 'confirmed' NOT NULL,
	`allocated_kobo` integer DEFAULT 0 NOT NULL,
	`refunded_kobo` integer DEFAULT 0 NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`idempotency_key` text,
	`reversed_at` text,
	`reversed_by` text,
	`reversal_reason` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payments_receipt_uq` ON `payments` (`school_id`,`receipt_no`);--> statement-breakpoint
CREATE UNIQUE INDEX `payments_idem_uq` ON `payments` (`school_id`,`idempotency_key`);--> statement-breakpoint
CREATE INDEX `payments_household_idx` ON `payments` (`household_id`);--> statement-breakpoint
CREATE INDEX `payments_date_idx` ON `payments` (`school_id`,`transaction_date`);--> statement-breakpoint
CREATE TABLE `payroll_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`run_id` text NOT NULL,
	`staff_id` text NOT NULL,
	`staff_name` text NOT NULL,
	`department` text NOT NULL,
	`basic_kobo` integer DEFAULT 0 NOT NULL,
	`allowances_kobo` integer DEFAULT 0 NOT NULL,
	`bonuses_kobo` integer DEFAULT 0 NOT NULL,
	`gross_kobo` integer DEFAULT 0 NOT NULL,
	`deductions_kobo` integer DEFAULT 0 NOT NULL,
	`loan_recovery_kobo` integer DEFAULT 0 NOT NULL,
	`net_kobo` integer DEFAULT 0 NOT NULL,
	`breakdown` text NOT NULL,
	`bank_name` text,
	`account_number` text,
	`account_name` text,
	`disbursement_status` text DEFAULT 'pending' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `payroll_lines_run_idx` ON `payroll_lines` (`run_id`);--> statement-breakpoint
CREATE TABLE `payroll_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`period` text NOT NULL,
	`pay_date` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`gross_kobo` integer DEFAULT 0 NOT NULL,
	`deductions_kobo` integer DEFAULT 0 NOT NULL,
	`net_kobo` integer DEFAULT 0 NOT NULL,
	`headcount` integer DEFAULT 0 NOT NULL,
	`prepared_by` text,
	`prepared_by_name` text,
	`reviewed_by` text,
	`reviewed_by_name` text,
	`approved_by` text,
	`approved_by_name` text,
	`disbursed_at` text,
	`payment_reference` text,
	`notes` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payroll_runs_period_uq` ON `payroll_runs` (`school_id`,`period`);--> statement-breakpoint
CREATE TABLE `receipt_events` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`payment_id` text NOT NULL,
	`type` text NOT NULL,
	`actor_name` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `refunds` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`payment_id` text NOT NULL,
	`household_id` text NOT NULL,
	`amount_kobo` integer DEFAULT 0 NOT NULL,
	`method` text NOT NULL,
	`reference` text,
	`reason` text NOT NULL,
	`approved_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rollovers` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`from_term_id` text NOT NULL,
	`to_term_id` text NOT NULL,
	`is_session_change` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`decisions` text DEFAULT '[]' NOT NULL,
	`summary` text,
	`initiated_by` text,
	`initiated_by_name` text,
	`approved_by` text,
	`approved_by_name` text,
	`published_at` text,
	`rolled_back_at` text,
	`rollback_reason` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `rollovers_terms_idx` ON `rollovers` (`from_term_id`,`to_term_id`);--> statement-breakpoint
CREATE TABLE `salary_components` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`staff_id` text,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`calc` text NOT NULL,
	`value` integer NOT NULL,
	`statutory` text DEFAULT 'none' NOT NULL,
	`recurring` integer DEFAULT true NOT NULL,
	`period` text,
	`effective_from` text,
	`effective_to` text,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `saved_views` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`user_id` text NOT NULL,
	`page` text NOT NULL,
	`name` text NOT NULL,
	`query` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `schools` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`short_name` text NOT NULL,
	`motto` text,
	`address` text,
	`city` text,
	`state` text,
	`phone` text,
	`email` text,
	`website` text,
	`brand_color` text DEFAULT '#2563EB' NOT NULL,
	`currency` text DEFAULT 'NGN' NOT NULL,
	`timezone` text DEFAULT 'Africa/Lagos' NOT NULL,
	`receipt_prefix` text DEFAULT 'RCT' NOT NULL,
	`invoice_prefix` text DEFAULT 'INV' NOT NULL,
	`expense_prefix` text DEFAULT 'EXP' NOT NULL,
	`next_receipt_no` integer DEFAULT 1 NOT NULL,
	`next_invoice_no` integer DEFAULT 1 NOT NULL,
	`next_expense_no` integer DEFAULT 1 NOT NULL,
	`next_adjustment_no` integer DEFAULT 1 NOT NULL,
	`next_admission_no` integer DEFAULT 1 NOT NULL,
	`admission_prefix` text DEFAULT 'KLS' NOT NULL,
	`bank_name` text,
	`bank_account_name` text,
	`bank_account_number` text,
	`receipt_footer` text,
	`settings` text NOT NULL,
	`onboarding_completed_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `service_subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`student_id` text NOT NULL,
	`service_id` text NOT NULL,
	`term_id` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text,
	`pickup_point` text,
	`price_kobo` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `subs_student_idx` ON `service_subscriptions` (`student_id`);--> statement-breakpoint
CREATE INDEX `subs_service_idx` ON `service_subscriptions` (`service_id`,`term_id`);--> statement-breakpoint
CREATE TABLE `services` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`type` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`price_kobo` integer DEFAULT 0 NOT NULL,
	`category_id` text,
	`capacity` integer,
	`schedule` text,
	`coordinator` text,
	`stops` text DEFAULT '[]' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `staff` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`employee_id` text NOT NULL,
	`first_name` text NOT NULL,
	`last_name` text NOT NULL,
	`job_title` text NOT NULL,
	`department` text NOT NULL,
	`cost_centre` text,
	`employment_type` text DEFAULT 'full_time' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`start_date` text NOT NULL,
	`phone` text,
	`email` text,
	`bank_name` text,
	`account_number` text,
	`account_name` text,
	`basic_salary_kobo` integer DEFAULT 0 NOT NULL,
	`pay_cycle` text DEFAULT 'monthly' NOT NULL,
	`pension_pin` text,
	`tax_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `staff_loans` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`staff_id` text NOT NULL,
	`type` text NOT NULL,
	`principal_kobo` integer DEFAULT 0 NOT NULL,
	`monthly_recovery_kobo` integer DEFAULT 0 NOT NULL,
	`recovered_kobo` integer DEFAULT 0 NOT NULL,
	`reason` text,
	`status` text DEFAULT 'active' NOT NULL,
	`start_period` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `stock_movements` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`item_id` text NOT NULL,
	`type` text NOT NULL,
	`quantity` integer NOT NULL,
	`unit_cost_kobo` integer DEFAULT 0 NOT NULL,
	`student_id` text,
	`invoice_line_id` text,
	`note` text,
	`actor_name` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stock_movements_line_uq` ON `stock_movements` (`invoice_line_id`);--> statement-breakpoint
CREATE INDEX `stock_item_idx` ON `stock_movements` (`item_id`);--> statement-breakpoint
CREATE TABLE `student_discounts` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`student_id` text NOT NULL,
	`scheme_id` text NOT NULL,
	`term_id` text,
	`status` text DEFAULT 'approved' NOT NULL,
	`reason` text,
	`requested_by` text,
	`approved_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `student_discounts_student_idx` ON `student_discounts` (`student_id`);--> statement-breakpoint
CREATE TABLE `student_timeline` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`student_id` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`detail` text,
	`ref_type` text,
	`ref_id` text,
	`actor_name` text,
	`occurred_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `timeline_student_idx` ON `student_timeline` (`student_id`);--> statement-breakpoint
CREATE TABLE `students` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`household_id` text NOT NULL,
	`admission_no` text NOT NULL,
	`first_name` text NOT NULL,
	`middle_name` text,
	`last_name` text NOT NULL,
	`preferred_name` text,
	`date_of_birth` text,
	`gender` text DEFAULT 'unspecified' NOT NULL,
	`admission_date` text NOT NULL,
	`class_id` text,
	`status` text DEFAULT 'active' NOT NULL,
	`category` text DEFAULT 'regular' NOT NULL,
	`medical_notes` text,
	`notes` text,
	`exit_date` text,
	`exit_reason` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `students_adm_uq` ON `students` (`school_id`,`admission_no`);--> statement-breakpoint
CREATE INDEX `students_household_idx` ON `students` (`household_id`);--> statement-breakpoint
CREATE INDEX `students_class_idx` ON `students` (`class_id`);--> statement-breakpoint
CREATE TABLE `terms` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`session_id` text NOT NULL,
	`number` integer NOT NULL,
	`name` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`fee_due_date` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `terms_school_idx` ON `terms` (`school_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`phone` text,
	`password_hash` text NOT NULL,
	`failed_logins` integer DEFAULT 0 NOT NULL,
	`locked_until` text,
	`last_login_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_uq` ON `users` (`email`);--> statement-breakpoint
CREATE TABLE `webhook_events` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text,
	`provider` text NOT NULL,
	`event_key` text NOT NULL,
	`payload` text,
	`outcome` text NOT NULL,
	`payment_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `webhook_events_uq` ON `webhook_events` (`provider`,`event_key`);