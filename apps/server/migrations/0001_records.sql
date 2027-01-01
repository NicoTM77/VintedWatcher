CREATE TABLE "attachment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"purchase_id" uuid,
	"sale_id" uuid,
	"item_id" uuid,
	"path" text NOT NULL,
	"thumbnail_path" text,
	"original_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"void_reason" text,
	CONSTRAINT "attachment_path_unique" UNIQUE("path"),
	CONSTRAINT "attachment_one_owner" CHECK (num_nonnulls("attachment"."purchase_id", "attachment"."sale_id", "attachment"."item_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"entity" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"action" text NOT NULL,
	"reason" text,
	"changes" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"scope" text NOT NULL,
	"purchase_id" uuid,
	"position" integer DEFAULT 0 NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"brand" text,
	"category" text,
	"size" text,
	"color" text,
	"condition" text,
	"cost_cents" bigint,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_number_unique" UNIQUE("number"),
	CONSTRAINT "item_business_needs_purchase" CHECK ("item"."scope" = 'private' or "item"."purchase_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "item_counter" (
	"year" integer PRIMARY KEY NOT NULL,
	"last" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" text NOT NULL,
	"source_url" text,
	"external_id" text,
	"status" text NOT NULL,
	"ordered_on" date NOT NULL,
	"received_on" date,
	"ended_on" date,
	"supplier_vat_type" text DEFAULT 'unknown' NOT NULL,
	"supplier_name" text,
	"supplier_address" text,
	"supplier_username" text,
	"goods_cents" bigint,
	"shipping_cents" bigint DEFAULT 0 NOT NULL,
	"fee_cents" bigint DEFAULT 0 NOT NULL,
	"refund_cents" bigint,
	"refund_on" date,
	"original_currency" text,
	"original_amount_cents" bigint,
	"notes" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sale" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sales_account_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"status" text NOT NULL,
	"listing_url" text,
	"external_id" text,
	"offered_on" date,
	"sold_on" date,
	"sent_on" date,
	"received_on" date,
	"completed_on" date,
	"ended_on" date,
	"asking_cents" bigint,
	"price_cents" bigint,
	"shipping_charged_cents" bigint DEFAULT 0 NOT NULL,
	"credited_cents" bigint,
	"refund_cents" bigint,
	"refund_on" date,
	"compensation_cents" bigint,
	"buyer_name" text,
	"buyer_address" text,
	"buyer_username" text,
	"carrier" text,
	"tracking_number" text,
	"notes" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sale_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sale_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"price_cents" bigint,
	"active" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_account" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform" text NOT NULL,
	"name" text NOT NULL,
	"default_scope" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_purchase_id_purchase_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."purchase"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_sale_id_sale_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sale"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_item_id_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_purchase_id_purchase_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."purchase"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale" ADD CONSTRAINT "sale_sales_account_id_sales_account_id_fk" FOREIGN KEY ("sales_account_id") REFERENCES "public"."sales_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_item" ADD CONSTRAINT "sale_item_sale_id_sale_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sale"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_item" ADD CONSTRAINT "sale_item_item_id_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attachment_purchase_idx" ON "attachment" USING btree ("purchase_id");--> statement-breakpoint
CREATE INDEX "attachment_sale_idx" ON "attachment" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "attachment_item_idx" ON "attachment" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "attachment_sha256_idx" ON "attachment" USING btree ("sha256");--> statement-breakpoint
CREATE INDEX "audit_log_entity_idx" ON "audit_log" USING btree ("entity_id","id");--> statement-breakpoint
CREATE INDEX "item_purchase_idx" ON "item" USING btree ("purchase_id");--> statement-breakpoint
CREATE INDEX "purchase_ordered_idx" ON "purchase" USING btree ("ordered_on");--> statement-breakpoint
CREATE INDEX "purchase_status_idx" ON "purchase" USING btree ("status");--> statement-breakpoint
CREATE INDEX "sale_status_idx" ON "sale" USING btree ("status");--> statement-breakpoint
CREATE INDEX "sale_account_idx" ON "sale" USING btree ("sales_account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_item_unique_idx" ON "sale_item" USING btree ("sale_id","item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_item_active_idx" ON "sale_item" USING btree ("item_id") WHERE "sale_item"."active";--> statement-breakpoint
CREATE INDEX "sale_item_item_idx" ON "sale_item" USING btree ("item_id");--> statement-breakpoint
CREATE FUNCTION "audit_log_is_final"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'audit_log entries cannot be changed or deleted';
END $$;--> statement-breakpoint
CREATE TRIGGER "audit_log_is_final" BEFORE UPDATE OR DELETE OR TRUNCATE ON "audit_log" FOR EACH STATEMENT EXECUTE FUNCTION "audit_log_is_final"();--> statement-breakpoint
INSERT INTO "sales_account" ("platform", "name", "default_scope") VALUES ('vinted', 'Vinted', 'business');
