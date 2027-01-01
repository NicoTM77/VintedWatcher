ALTER TABLE "item" DROP CONSTRAINT "item_business_needs_purchase";--> statement-breakpoint
ALTER TABLE "item" ADD COLUMN "no_purchase" text;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_one_origin" CHECK ("item"."purchase_id" is null or "item"."no_purchase" is null);--> statement-breakpoint
-- What each item cost and brought in. An amount for several items is split in proportion to their
-- shares. Each share is the difference of two rounded running totals, so the shares add up exactly.
CREATE VIEW "item_trade" AS
SELECT
  i.id AS item_id,
  CASE
    WHEN p.goods_cents IS NULL OR i.cost_cents IS NULL THEN NULL
    WHEN p.goods_cents + p.shipping_cents + p.fee_cents = 0 THEN 0
    ELSE (
      SELECT (
        round(paid.net * sum(o.cost_cents) / paid.total)
        - round(paid.net * (sum(o.cost_cents) - i.cost_cents) / paid.total)
      )::int
      FROM item o,
        LATERAL (
          SELECT
            greatest(p.goods_cents - coalesce(p.refund_cents, 0), 0)::numeric AS net,
            (p.goods_cents + p.shipping_cents + p.fee_cents)::numeric AS total
        ) paid
      WHERE o.purchase_id = i.purchase_id AND (o.position, o.number) <= (i.position, i.number)
      GROUP BY paid.net, paid.total
    )
  END AS bought_cents,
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
  END AS sold_cents
FROM item i
LEFT JOIN purchase p ON p.id = i.purchase_id
LEFT JOIN sale_item si ON si.item_id = i.id AND si.active
LEFT JOIN sale s ON s.id = si.sale_id
LEFT JOIN LATERAL (
  SELECT CASE
    WHEN s.status = 'lost' THEN coalesce(s.compensation_cents, 0)
    ELSE s.price_cents + s.shipping_charged_cents - coalesce(s.refund_cents, 0)
  END::numeric AS net
) earned ON true;
