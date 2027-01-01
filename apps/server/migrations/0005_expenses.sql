CREATE TABLE "expense" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"description" text NOT NULL,
	"category" text NOT NULL,
	"paid_on" date NOT NULL,
	"amount_cents" bigint NOT NULL,
	"input_vat_cents" bigint,
	"supplier_name" text,
	"external_id" text,
	"payment_method" text,
	"notes" text,
	"cancel_reason" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attachment" DROP CONSTRAINT "attachment_one_owner";--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "expense_id" uuid;--> statement-breakpoint
CREATE INDEX "expense_paid_idx" ON "expense" USING btree ("paid_on");--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_expense_id_expense_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."expense"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attachment_expense_idx" ON "attachment" USING btree ("expense_id");--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_one_owner" CHECK (num_nonnulls("attachment"."purchase_id", "attachment"."sale_id", "attachment"."item_id", "attachment"."expense_id") = 1);