CREATE TABLE "settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"buyer_name" text NOT NULL,
	"buyer_address" text NOT NULL,
	"issued_at" text NOT NULL,
	CONSTRAINT "settings_one_row" CHECK ("settings"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "purchase" ADD COLUMN "place" text;--> statement-breakpoint
ALTER TABLE "purchase" ADD COLUMN "seller_shipping_cents" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase" ADD COLUMN "other_cents" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase" ADD COLUMN "input_vat_cents" bigint;--> statement-breakpoint
ALTER TABLE "sale" ADD COLUMN "listing_title" text;--> statement-breakpoint
ALTER TABLE "sale" ADD COLUMN "vat_type" text;--> statement-breakpoint
ALTER TABLE "sales_account" ADD COLUMN "default_vat_type" text;--> statement-breakpoint
-- As in 0002, with the new amounts. What the seller got for shipping belongs to the buying price.
-- New are the costs after refunds and the deductible VAT.
CREATE OR REPLACE VIEW "item_trade" AS
SELECT
  i.id AS item_id,
  CASE
    WHEN i.cost_cents IS NULL THEN NULL
    WHEN paid.total = 0 THEN 0
    ELSE round(paid.goods * run.upto / paid.total) - round(paid.goods * (run.upto - i.cost_cents) / paid.total)
  END::int AS bought_cents,
  s.id AS sale_id,
  CASE
    WHEN s.status IS NULL OR s.status IN ('draft', 'offered') THEN NULL
    WHEN s.price_cents = 0 THEN CASE WHEN si.position = 0 THEN earned.net ELSE 0 END::int
    ELSE (
      SELECT (
        round(earned.net * sum(o.price_cents) / s.price_cents)
        - round(earned.net * (sum(o.price_cents) - si.price_cents) / s.price_cents)
      )::int
      FROM sale_item o
      WHERE o.sale_id = s.id AND o.position <= si.position
    )
  END AS sold_cents,
  CASE
    WHEN p.id IS NULL OR i.cost_cents IS NULL THEN i.cost_cents
    WHEN paid.total = 0 THEN 0
    ELSE round(paid.net * run.upto / paid.total) - round(paid.net * (run.upto - i.cost_cents) / paid.total)
  END::int AS cost_cents,
  CASE
    WHEN i.cost_cents IS NULL OR paid.total = 0 THEN NULL
    ELSE round(paid.vat * run.upto / paid.total) - round(paid.vat * (run.upto - i.cost_cents) / paid.total)
  END::int AS input_vat_cents
FROM item i
LEFT JOIN purchase p ON p.id = i.purchase_id
LEFT JOIN LATERAL (
  SELECT
    all_paid.total,
    greatest(all_paid.total - coalesce(p.refund_cents, 0), 0) AS net,
    greatest(p.goods_cents + p.seller_shipping_cents - coalesce(p.refund_cents, 0), 0)::numeric AS goods,
    p.input_vat_cents::numeric AS vat
  FROM (
    SELECT (
      p.goods_cents + p.seller_shipping_cents + p.shipping_cents + p.fee_cents + p.other_cents
    )::numeric AS total
  ) all_paid
) paid ON true
LEFT JOIN LATERAL (
  SELECT sum(o.cost_cents) AS upto
  FROM item o
  WHERE o.purchase_id = i.purchase_id AND (o.position, o.number) <= (i.position, i.number)
) run ON true
LEFT JOIN sale_item si ON si.item_id = i.id AND si.active
LEFT JOIN sale s ON s.id = si.sale_id
LEFT JOIN LATERAL (
  SELECT CASE
    WHEN s.status = 'lost' THEN coalesce(s.compensation_cents, 0)
    ELSE s.price_cents + s.shipping_charged_cents - coalesce(s.refund_cents, 0)
  END::numeric AS net
) earned ON true;
