BEGIN;
DO $$ BEGIN
 IF current_database() NOT IN ('bricklab_commerce_check','bricklab_browser_test') THEN RAISE EXCEPTION 'test database required'; END IF;
END $$;
INSERT INTO bricklab.users(id,email,display_name,password_hash,email_verified_at) VALUES
 ('00000000-0000-4000-8000-000000000201','hub-admin@example.invalid','Hub admin','test',now()),
 ('00000000-0000-4000-8000-000000000202','hub-user@example.invalid','Hub user','test',now()),
 ('00000000-0000-4000-8000-000000000203','hub-other@example.invalid','Hub other','test',now());
INSERT INTO bricklab.admin_accounts(user_id) VALUES('00000000-0000-4000-8000-000000000201');
SET LOCAL ROLE bricklab_app;
SELECT set_config('bricklab.user_id','',true);
DO $$ BEGIN
 IF bricklab.claim_telegram_welcome_v1() THEN RAISE EXCEPTION 'anonymous invitation claim'; END IF;
 IF has_table_privilege(current_user,'bricklab.telegram_welcome_v1','SELECT') OR has_table_privilege(current_user,'bricklab.telegram_welcome_v1','INSERT') THEN RAISE EXCEPTION 'invitation records directly accessible'; END IF;
END $$;
SELECT set_config('bricklab.user_id','00000000-0000-4000-8000-000000000203',true);
DO $$ BEGIN
 IF bricklab.telegram_invite_stats(30) IS NOT NULL THEN RAISE EXCEPTION 'non-admin invitation stats'; END IF;
 IF has_table_privilege(current_user,'bricklab.telegram_invite_v2','SELECT') OR has_table_privilege(current_user,'bricklab.telegram_invite_events','SELECT') OR has_table_privilege(current_user,'bricklab.telegram_invite_group_join','SELECT') THEN RAISE EXCEPTION 'private invitation records exposed'; END IF;
 IF NOT bricklab.telegram_invite_group_join(repeat('e',64),'group_qr') THEN RAISE EXCEPTION 'group join missing'; END IF;
 IF bricklab.telegram_invite_group_join(repeat('e',64),'group_button') THEN RAISE EXCEPTION 'duplicate Telegram member'; END IF;
 IF NOT bricklab.telegram_invite_reserve(repeat('c',32)) THEN RAISE EXCEPTION 'reservation failed'; END IF;
 IF bricklab.telegram_invite_reserve(repeat('d',32)) THEN RAISE EXCEPTION 'parallel reservation'; END IF;
 IF bricklab.telegram_invite_confirm(repeat('d',32)) THEN RAISE EXCEPTION 'wrong token confirmed'; END IF;
 IF bricklab.telegram_invite_event(repeat('c',32),'bot_qr') THEN RAISE EXCEPTION 'event before impression'; END IF;
 IF NOT bricklab.telegram_invite_confirm(repeat('c',32)) THEN RAISE EXCEPTION 'confirmation failed'; END IF;
 IF NOT bricklab.telegram_invite_confirm(repeat('c',32)) THEN RAISE EXCEPTION 'confirmation not idempotent'; END IF;
 IF bricklab.telegram_invite_reserve(repeat('d',32)) THEN RAISE EXCEPTION 'duplicate invitation'; END IF;
 IF NOT bricklab.telegram_invite_event(repeat('c',32),'bot_qr') THEN RAISE EXCEPTION 'QR event failed'; END IF;
 IF NOT bricklab.telegram_invite_event(repeat('c',32),'bot_qr') THEN RAISE EXCEPTION 'repeat QR event failed'; END IF;
END $$;
DO $$ BEGIN
 IF bricklab.claim_telegram_welcome_v1() THEN RAISE EXCEPTION 'duplicate invitation for unlinked account'; END IF;
END $$;
SELECT set_config('bricklab.user_id','00000000-0000-4000-8000-000000000202',true);
DO $$ BEGIN
 IF NOT bricklab.claim_telegram_welcome_v1() THEN RAISE EXCEPTION 'other account suppressed invitation'; END IF;
 IF bricklab.claim_telegram_welcome_v1() THEN RAISE EXCEPTION 'duplicate invitation'; END IF;
 IF NOT bricklab.telegram_pair_code(repeat('a',64)) THEN RAISE EXCEPTION 'pairing creation failed'; END IF;
 IF NOT bricklab.telegram_claim(repeat('a',64),900002) THEN RAISE EXCEPTION 'pairing failed'; END IF;
 IF bricklab.telegram_claim(repeat('a',64),900003) THEN RAISE EXCEPTION 'pairing replay'; END IF;
 IF bricklab.telegram_identity(900002) IS DISTINCT FROM '00000000-0000-4000-8000-000000000202'::uuid THEN RAISE EXCEPTION 'incorrect identity'; END IF;
 IF (bricklab.telegram_link_status()->>'marketing')::boolean THEN RAISE EXCEPTION 'marketing enabled without consent'; END IF;
 IF bricklab.hub_admin_create_promo('HUBTEST',7,1,now()+interval '1 day') THEN RAISE EXCEPTION 'non-admin created promo'; END IF;
 IF bricklab.hub_campaign_create('Unauthorized',now()) IS NOT NULL THEN RAISE EXCEPTION 'non-admin campaign'; END IF;
 IF (bricklab.telegram_link_status()->>'personalPush')::boolean THEN RAISE EXCEPTION 'push enabled without consent'; END IF;
 IF NOT bricklab.hub_personal_preferences(true) THEN RAISE EXCEPTION 'personal consent failed'; END IF;
 IF NOT bricklab.telegram_marketing(true) THEN RAISE EXCEPTION 'consent failed'; END IF;
END $$;
SELECT set_config('bricklab.user_id','00000000-0000-4000-8000-000000000201',true);
DO $$ DECLARE cid uuid; BEGIN
 IF (bricklab.telegram_invite_stats(30)->'groupJoins'->>'group_qr')::int<>1 THEN RAISE EXCEPTION 'group join stats incorrect'; END IF;
 IF (bricklab.telegram_invite_stats(30)->>'shown')::int<>1 OR (bricklab.telegram_invite_stats(30)->>'converted')::int<>1 OR (bricklab.telegram_invite_stats(30)->'sources'->'bot_qr'->>'hits')::int<>2 THEN RAISE EXCEPTION 'invitation stats incorrect'; END IF;
 IF NOT bricklab.hub_admin_create_promo('HUBTEST',7,1,now()+interval '1 day') THEN RAISE EXCEPTION 'promo creation failed'; END IF;
 cid:=bricklab.hub_campaign_create('Test announcement',now(),'free');
 IF cid IS NULL OR NOT bricklab.hub_campaign_queue(cid) THEN RAISE EXCEPTION 'campaign enqueue failed'; END IF;
 IF bricklab.hub_campaign_queue(cid) THEN RAISE EXCEPTION 'campaign queued twice'; END IF;
 IF (bricklab.hub_campaign_list()->>'eligible')::int<>1 THEN RAISE EXCEPTION 'unexpected audience'; END IF;
END $$;
SELECT set_config('bricklab.user_id','00000000-0000-4000-8000-000000000202',true);
DO $$ BEGIN
 IF NOT bricklab.hub_redeem_promo('HUBTEST') THEN RAISE EXCEPTION 'promo failed'; END IF;
 IF bricklab.hub_redeem_promo('HUBTEST') THEN RAISE EXCEPTION 'promo redeemed twice'; END IF;
 IF (SELECT count(*) FROM bricklab.hub_promo_grants)<>1 THEN RAISE EXCEPTION 'missing grant'; END IF;
 IF NOT bricklab.hub_personal_preferences(false) THEN RAISE EXCEPTION 'personal opt-out failed'; END IF;
 IF NOT bricklab.telegram_marketing(false) THEN RAISE EXCEPTION 'opt-out failed'; END IF;
END $$;
SELECT set_config('bricklab.user_id','00000000-0000-4000-8000-000000000203',true);
DO $$ BEGIN
 IF bricklab.hub_redeem_promo('HUBTEST') THEN RAISE EXCEPTION 'promo limit exceeded'; END IF;
 IF EXISTS(SELECT 1 FROM bricklab.hub_promo_grants) THEN RAISE EXCEPTION 'cross-account grants'; END IF;
END $$;
SELECT set_config('bricklab.user_id','00000000-0000-4000-8000-000000000201',true);
DO $$ BEGIN
 IF NOT bricklab.hub_prepare_personal() THEN RAISE EXCEPTION 'personal preparation failed'; END IF;
 IF bricklab.hub_personal_claim() IS NOT NULL THEN RAISE EXCEPTION 'personal opt-out ignored'; END IF;
 IF bricklab.hub_campaign_claim() IS NOT NULL THEN RAISE EXCEPTION 'unsubscribed recipient claimed'; END IF;
END $$;
RESET ROLE;
SELECT bricklab.hub_add_event('00000000-0000-4000-8000-000000000202','test:inbox','follow','Test event');
SET LOCAL ROLE bricklab_app;
SELECT set_config('bricklab.user_id','00000000-0000-4000-8000-000000000202',true);
DO $$ BEGIN
 IF jsonb_array_length(bricklab.hub_personal_inbox())<1 THEN RAISE EXCEPTION 'personal inbox missing events'; END IF;
 IF NOT bricklab.hub_personal_preferences(true) THEN RAISE EXCEPTION 'personal opt-in failed'; END IF;
END $$;
RESET ROLE;
SELECT bricklab.hub_add_event('00000000-0000-4000-8000-000000000202','test:delivery','follow','Test event');
SELECT bricklab.hub_add_event('00000000-0000-4000-8000-000000000202','test:delivery','follow','Duplicate');
SET LOCAL ROLE bricklab_app;
SELECT set_config('bricklab.user_id','00000000-0000-4000-8000-000000000201',true);
DO $$ DECLARE item jsonb; BEGIN
 item:=bricklab.hub_personal_claim();
 IF item IS NULL OR item->>'chatId'<>'900002' THEN RAISE EXCEPTION 'personal delivery missing'; END IF;
 IF NOT bricklab.hub_personal_finish((item->>'attempt')::uuid,'sent',0) THEN RAISE EXCEPTION 'personal finish failed'; END IF;
 IF bricklab.hub_personal_claim() IS NOT NULL THEN RAISE EXCEPTION 'duplicate personal event'; END IF;
END $$;
SELECT set_config('bricklab.user_id','00000000-0000-4000-8000-000000000202',true);
DO $$ BEGIN
 IF NOT bricklab.telegram_unlink() THEN RAISE EXCEPTION 'unlink failed'; END IF;
 IF bricklab.telegram_identity(900002) IS NOT NULL THEN RAISE EXCEPTION 'identity persisted after unlink'; END IF;
END $$;
ROLLBACK;
