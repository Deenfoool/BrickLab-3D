-- Separate durable buyer mail from operator Telegram and the existing fiscal receipt queue.
-- Deliberately no historical backfill: deploying must not send old purchases.
CREATE TABLE bricklab.commerce_customer_mail (
 event_id bigint PRIMARY KEY REFERENCES bricklab.commerce_events(id) ON DELETE CASCADE,
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 sent_at timestamptz
);
REVOKE ALL ON bricklab.commerce_customer_mail FROM PUBLIC,bricklab_app;
CREATE INDEX commerce_customer_mail_due ON bricklab.commerce_customer_mail(next_attempt_at,event_id) WHERE sent_at IS NULL;

CREATE FUNCTION bricklab.commerce_enqueue_customer_mail() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
 BEGIN
 IF NEW.event IN ('succeeded','refunded','receipt_canceled') AND EXISTS (
   SELECT 1 FROM bricklab.commerce_orders o WHERE o.id=NEW.order_id
     AND o.environment='live' AND o.provider='yookassa'
     AND o.accepted_at IS NOT NULL AND o.offer_version IS NOT NULL
 ) THEN
   INSERT INTO bricklab.commerce_customer_mail(event_id) VALUES(NEW.id) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
 END $$;
CREATE TRIGGER commerce_enqueue_customer_mail AFTER INSERT ON bricklab.commerce_events
 FOR EACH ROW EXECUTE FUNCTION bricklab.commerce_enqueue_customer_mail();

CREATE FUNCTION bricklab.commerce_claim_customer_mail()
 RETURNS TABLE(event_id bigint,event text,order_number bigint,sku text,title text,amount_kopecks integer,email text,occurred_at timestamptz)
 LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
 WITH due AS (
  SELECT m.event_id FROM bricklab.commerce_customer_mail m
  JOIN bricklab.commerce_events e ON e.id=m.event_id
  JOIN bricklab.commerce_orders o ON o.id=e.order_id
  JOIN bricklab.users u ON u.id=o.user_id
  WHERE m.sent_at IS NULL AND m.next_attempt_at<=now() AND u.email_verified_at IS NOT NULL
    AND o.environment='live' AND o.provider='yookassa'
    AND e.event IN ('succeeded','refunded','receipt_canceled')
    AND (e.event<>'receipt_canceled' OR (o.fiscal_state='canceled' AND NOT o.receipt_correction_pending))
  ORDER BY m.event_id LIMIT 5 FOR UPDATE OF m SKIP LOCKED
 ), claimed AS (
  UPDATE bricklab.commerce_customer_mail m SET next_attempt_at=now()+interval '5 minutes'
  FROM due WHERE m.event_id=due.event_id RETURNING m.event_id
 )
 SELECT c.event_id,e.event,o.order_number,o.sku,o.title,o.amount_kopecks,u.email::text,e.created_at
 FROM claimed c JOIN bricklab.commerce_events e ON e.id=c.event_id
 JOIN bricklab.commerce_orders o ON o.id=e.order_id JOIN bricklab.users u ON u.id=o.user_id
 ORDER BY c.event_id
 $$;
CREATE FUNCTION bricklab.commerce_ack_customer_mail(p_event bigint) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
 BEGIN
 UPDATE bricklab.commerce_customer_mail SET sent_at=now() WHERE event_id=p_event AND sent_at IS NULL;
 RETURN FOUND;
 END $$;
REVOKE ALL ON FUNCTION bricklab.commerce_enqueue_customer_mail(),bricklab.commerce_claim_customer_mail(),bricklab.commerce_ack_customer_mail(bigint) FROM PUBLIC,bricklab_app;
GRANT EXECUTE ON FUNCTION bricklab.commerce_claim_customer_mail(),bricklab.commerce_ack_customer_mail(bigint) TO bricklab_app;
