CREATE TABLE "backup_run" (
	"id" uuid PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"manual" boolean NOT NULL,
	"error" text,
	"size_bytes" bigint,
	"files_total" integer,
	"files_copied" integer,
	"files_damaged" integer
);
--> statement-breakpoint
CREATE TABLE "backup_store" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"store_id" uuid NOT NULL,
	CONSTRAINT "backup_store_one_row" CHECK ("backup_store"."id" = 1)
);
--> statement-breakpoint
CREATE INDEX "backup_run_started_idx" ON "backup_run" USING btree ("started_at");