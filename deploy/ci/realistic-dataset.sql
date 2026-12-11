-- A realistic amount of FAKE data for restore drills and performance checks (T8.2; same size as the M7 measurement in
-- ADR-047): 300,000 tickets over two years, their payments, refunds and events. Run it ONLY in a throw-away database
-- that has the migrations applied and no data. No real person: names, phones and emails are generated
-- (example.test never receives mail).
--   psql -v ON_ERROR_STOP=1 -d <scratch database> -f realistic-dataset.sql
\set tickets 300000
BEGIN;

-- weekly_hours (ADR-061): 9:00 ص – 5:00 م every day, Riyadh time.
INSERT INTO branches (name_ar, slug, address_ar, weekly_hours)
SELECT 'فرع التجربة', 'drill-branch', 'عنوان تجريبي',
       jsonb_object_agg(day, '[{"open": "09:00", "close": "17:00"}]'::jsonb)
FROM unnest(ARRAY['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri']) AS day;
INSERT INTO categories (slug, name_ar) VALUES ('drill-category', 'فئة تجريبية');
INSERT INTO service_groups (category_id, slug, name_ar)
SELECT id, 'drill-group', 'مجموعة تجريبية' FROM categories WHERE slug = 'drill-category';
INSERT INTO services (service_group_id, slug, name_ar, description_ar, price_halalas, required_docs_ar, form_schema)
SELECT id, 'drill-service', 'خدمة تجريبية', 'وصف', 15000, ARRAY['هوية'], '{"fields": []}'::jsonb
FROM service_groups WHERE slug = 'drill-group';

-- Status mix (per 100 tickets): 10 unpaid, 70 completed, 5 waiting, 7 timed out, 7 refunded, 1 cancelled.
INSERT INTO tickets (
  public_code, service_id, service_name_snapshot, price_halalas, branch_id, customer_name, customer_phone,
  customer_email, status, details, created_at, paid_at, due_at, completed_at, timed_out_at, pricing_model_snapshot,
  unit_price_halalas, quantity
)
SELECT
  -- the generator's alphabet (no 0, 1, I, L, O): each hex digit maps to one letter, so codes stay unique and valid
  'RZ-' || translate(lpad(upper(to_hex(g)), 8, '0'), '0123456789ABCDEF', '23456789ABCDEFGH'),
  s.id, s.name_ar, 15000, b.id,
  'عميل تجريبي ' || g, '9665' || lpad((g % 100000000)::text, 8, '0'), 'drill' || g || '@example.test',
  st::"TicketStatus",
  jsonb_build_object('nationalIdLast4', lpad((g % 10000)::text, 4, '0'), 'note', 'بيانات تجريبية'),
  created,
  CASE WHEN st IN ('UNPAID', 'CANCELLED') THEN NULL ELSE created + interval '5 minutes' END,
  CASE WHEN st IN ('UNPAID', 'CANCELLED') THEN NULL ELSE created + interval '3 days 5 minutes' END,
  CASE WHEN st = 'COMPLETED' THEN created + interval '1 day' END,
  CASE WHEN st IN ('TIMED_OUT', 'REFUNDED') THEN created + interval '3 days 5 minutes' END,
  'FIXED', 15000, 1
FROM generate_series(1, :tickets) g
CROSS JOIN (SELECT id, name_ar FROM services WHERE slug = 'drill-service') s
CROSS JOIN (SELECT id FROM branches WHERE slug = 'drill-branch') b
CROSS JOIN LATERAL (
  SELECT
    CASE
      WHEN g % 100 < 10 THEN 'UNPAID'
      WHEN g % 100 < 80 THEN 'COMPLETED'
      WHEN g % 100 < 85 THEN 'PAID_UNASSIGNED'
      WHEN g % 100 < 92 THEN 'TIMED_OUT'
      WHEN g % 100 < 99 THEN 'REFUNDED'
      ELSE 'CANCELLED'
    END AS st,
    now() - (g % 730) * interval '1 day' - (g % 1440) * interval '1 minute' AS created
) x;

INSERT INTO payments (id, ticket_id, gateway_id, amount_halalas, status, created_at, paid_at)
SELECT gen_random_uuid(), t.id, 'pay_drill_' || t.id, t.price_halalas,
  (CASE WHEN t.status = 'REFUNDED' THEN 'REFUNDED' ELSE 'PAID' END)::"PaymentStatus", t.created_at, t.paid_at
FROM tickets t WHERE t.paid_at IS NOT NULL;

INSERT INTO refunds (payment_id, status, gateway_refund_id, attempts, created_at)
SELECT p.id, 'SUCCEEDED', 'rf_drill_' || p.ticket_id, 1, p.paid_at + interval '3 days'
FROM payments p WHERE p.status = 'REFUNDED';

INSERT INTO ticket_events (ticket_id, type, actor_type, created_at)
SELECT id, 'created', 'customer', created_at FROM tickets
UNION ALL SELECT id, 'paid', 'system', paid_at FROM tickets WHERE paid_at IS NOT NULL
UNION ALL SELECT id, 'completed', 'employee', completed_at FROM tickets WHERE completed_at IS NOT NULL
UNION ALL SELECT id, 'timed_out', 'system', timed_out_at FROM tickets WHERE timed_out_at IS NOT NULL
UNION ALL SELECT id, 'refund_succeeded', 'system', timed_out_at + interval '1 hour' FROM tickets WHERE status = 'REFUNDED';

COMMIT;
ANALYZE;
SELECT (SELECT count(*) FROM tickets) AS tickets, (SELECT count(*) FROM payments) AS payments,
  (SELECT count(*) FROM refunds) AS refunds, (SELECT count(*) FROM ticket_events) AS events,
  pg_size_pretty(pg_database_size(current_database())) AS database_size;
