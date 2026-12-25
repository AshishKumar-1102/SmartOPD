CREATE TABLE IF NOT EXISTS `clinic_state` (
	`id` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`value` text NOT NULL
);
