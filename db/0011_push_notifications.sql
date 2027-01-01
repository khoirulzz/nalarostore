BEGIN;
-- Additive migration. No old messages are replayed; only future mutations enqueue events.
CREATE TABLE IF NOT EXISTS push_devices (
 installation_id uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 platform text NOT NULL CHECK(platform IN ('web','android')),
 token_hash text NOT NULL UNIQUE,
 token_sealed text NOT NULL,
 last_seen_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_devices_user ON push_devices(user_id,platform);
CREATE INDEX IF NOT EXISTS push_devices_seen ON push_devices(last_seen_at);
CREATE TABLE IF NOT EXISTS push_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 event_key text NOT NULL,
 store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
 audience text NOT NULL CHECK(audience IN ('seller','buyer')),
 recipient_user_id uuid REFERENCES users(id) ON DELETE CASCADE,
 route text NOT NULL CHECK(route IN ('orders','chat','inventory','billing','notifications')),
 resource_id uuid NOT NULL,
 title text NOT NULL, body text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((audience='buyer')=(recipient_user_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS push_events_store ON push_events(store_id,audience,created_at DESC);
CREATE INDEX IF NOT EXISTS push_events_retention ON push_events(created_at);
CREATE INDEX IF NOT EXISTS push_events_buyer ON push_events(recipient_user_id,created_at DESC) WHERE audience='buyer';
CREATE TABLE IF NOT EXISTS push_deliveries (
 event_id uuid NOT NULL REFERENCES push_events(id) ON DELETE CASCADE,
 installation_id uuid NOT NULL REFERENCES push_devices(installation_id) ON DELETE CASCADE,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','sent','failed','skipped')),
 attempts int NOT NULL DEFAULT 0,
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 lease_id uuid,
 PRIMARY KEY(event_id,installation_id)
);
CREATE INDEX IF NOT EXISTS push_deliveries_due ON push_deliveries(next_attempt_at) WHERE status IN ('pending','processing');
CREATE INDEX IF NOT EXISTS push_deliveries_device ON push_deliveries(installation_id);
CREATE TABLE IF NOT EXISTS buyer_notification_receipts (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 event_id uuid NOT NULL REFERENCES push_events(id) ON DELETE CASCADE,
 read_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,event_id)
);
-- Events and recipient snapshot are committed alongside the business transaction.
CREATE OR REPLACE FUNCTION nalaro_push_event(p_key text,p_store uuid,p_audience text,p_recipient uuid,p_route text,p_resource uuid,p_title text,p_body text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE eid uuid;
BEGIN
 IF p_audience='buyer' AND p_recipient IS NULL THEN RETURN; END IF;
 INSERT INTO push_events(event_key,store_id,audience,recipient_user_id,route,resource_id,title,body)
 VALUES(p_key,p_store,p_audience,p_recipient,p_route,p_resource,p_title,p_body) RETURNING id INTO eid;
 INSERT INTO push_deliveries(event_id,installation_id)
 SELECT eid,d.installation_id FROM push_devices d JOIN users u ON u.id=d.user_id
 WHERE u.email_verified_at IS NOT NULL AND d.last_seen_at>now()-interval '90 days' AND (
  (p_audience='buyer' AND d.platform='web' AND d.user_id=p_recipient) OR
  (p_audience='seller' AND EXISTS (SELECT 1 FROM stores s JOIN merchants m ON m.id=s.merchant_id JOIN merchant_memberships mm ON mm.merchant_id=s.merchant_id WHERE s.id=p_store AND s.status<>'suspended' AND m.status='active' AND mm.user_id=d.user_id AND (p_route<>'billing' OR mm.role IN ('owner','manager'))))
 );
END $$;
CREATE OR REPLACE FUNCTION nalaro_push_order() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k text;
BEGIN
 IF TG_OP='INSERT' THEN
  PERFORM nalaro_push_event('order:'||NEW.id,NEW.store_id,'seller',NULL,'orders',NEW.id,'Pesanan baru','Ada pesanan baru. Buka Nalaro Store untuk melihat detail.');
 ELSIF (OLD.order_status,OLD.payment_status,OLD.fulfillment_status) IS DISTINCT FROM (NEW.order_status,NEW.payment_status,NEW.fulfillment_status) THEN
  k:='status:'||NEW.id||':'||gen_random_uuid();
  PERFORM nalaro_push_event(k,NEW.store_id,'seller',NULL,'orders',NEW.id,'Status pesanan diperbarui','Buka Nalaro Store untuk memeriksa pesanan.');
  PERFORM nalaro_push_event(k,NEW.store_id,'buyer',NEW.buyer_user_id,'orders',NEW.id,CASE WHEN OLD.payment_status IS DISTINCT FROM NEW.payment_status AND NEW.payment_status='paid' THEN 'Pembayaran diverifikasi' ELSE 'Status pesanan diperbarui' END,'Masuk ke Nalaro Store untuk melihat status pesanan.');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER nalaro_push_order_trigger AFTER INSERT OR UPDATE OF order_status,payment_status,fulfillment_status ON orders FOR EACH ROW EXECUTE FUNCTION nalaro_push_order();
CREATE OR REPLACE FUNCTION nalaro_push_payment_review() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE buyer uuid;
BEGIN
 IF NEW.decision='rejected' THEN
  SELECT buyer_user_id INTO buyer FROM orders WHERE id=NEW.order_id AND store_id=NEW.store_id;
  PERFORM nalaro_push_event('payment:'||NEW.id,NEW.store_id,'buyer',buyer,'orders',NEW.order_id,'Pembayaran belum terverifikasi','Buka Nalaro Store untuk memeriksa pembayaran.');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER nalaro_push_review_trigger AFTER INSERT ON manual_payment_reviews FOR EACH ROW EXECUTE FUNCTION nalaro_push_payment_review();
CREATE OR REPLACE FUNCTION nalaro_push_chat() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c customer_conversations%ROWTYPE;
BEGIN
 SELECT * INTO c FROM customer_conversations WHERE id=NEW.conversation_id;
 IF NEW.sender_kind='buyer' THEN
  PERFORM nalaro_push_event('chat:'||NEW.id,c.store_id,'seller',NULL,'chat',c.id,'Pesan pelanggan','Buka Nalaro Store untuk membaca pesan baru.');
 ELSE
  PERFORM nalaro_push_event('chat:'||NEW.id,c.store_id,'buyer',c.buyer_user_id,'chat',c.id,'Pesan dari toko','Masuk ke Nalaro Store untuk membaca pesan baru.');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER nalaro_push_chat_trigger AFTER INSERT ON customer_messages FOR EACH ROW EXECUTE FUNCTION nalaro_push_chat();
CREATE OR REPLACE FUNCTION nalaro_push_stock() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE threshold integer;
BEGIN
 SELECT ss.low_stock_threshold INTO threshold FROM store_settings ss JOIN products p ON p.store_id=ss.store_id WHERE ss.store_id=NEW.store_id AND p.id=NEW.product_id AND p.status='active';
 IF threshold IS NOT NULL AND NEW.status='active' AND NEW.retired_at IS NULL AND NEW.stock_qty-NEW.reserved_qty<=threshold AND OLD.stock_qty-OLD.reserved_qty>threshold THEN
  PERFORM nalaro_push_event('stock:'||NEW.id||':'||(NEW.stock_qty-NEW.reserved_qty),NEW.store_id,'seller',NULL,'inventory',NEW.id,'Stok menipis','Periksa stok produk di Seller Center.');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER nalaro_push_stock_trigger AFTER UPDATE OF stock_qty,reserved_qty ON product_variants FOR EACH ROW EXECUTE FUNCTION nalaro_push_stock();
CREATE OR REPLACE FUNCTION nalaro_push_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sid uuid;
BEGIN
 IF TG_OP='UPDATE' AND OLD.status=NEW.status THEN RETURN NEW; END IF;
 IF NEW.status NOT IN ('unpaid','overdue','paid') THEN RETURN NEW; END IF;
 SELECT store_id INTO sid FROM store_subscriptions WHERE id=NEW.subscription_id;
 PERFORM nalaro_push_event('invoice:'||NEW.id||':'||NEW.status,sid,'seller',NULL,'billing',NEW.id,CASE NEW.status WHEN 'paid' THEN 'Tagihan lunas' WHEN 'overdue' THEN 'Tagihan jatuh tempo' ELSE 'Tagihan baru' END,'Buka bagian langganan untuk melihat detail tagihan.');
 RETURN NEW;
END $$;
CREATE TRIGGER nalaro_push_invoice_trigger AFTER INSERT OR UPDATE OF status ON subscription_invoices FOR EACH ROW EXECUTE FUNCTION nalaro_push_invoice();
COMMIT;
