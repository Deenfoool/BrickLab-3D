-- Isolated transactional tests for opt-in counters and referral rewards.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database()<>'bricklab_browser_test' THEN RAISE EXCEPTION 'wrong database'; END IF; END $$;
INSERT INTO bricklab.users(email,display_name,password_hash,email_verified_at) VALUES('ref-admin-'||gen_random_uuid()||'@example.invalid','Referral admin','test',now()) RETURNING id AS admin \gset
INSERT INTO bricklab.users(email,display_name,password_hash,email_verified_at) VALUES('ref-owner-'||gen_random_uuid()||'@example.invalid','Inviter','test',now()) RETURNING id AS inviter \gset
SELECT set_config('bricklab.test_ref_admin',:'admin',true),set_config('bricklab.test_ref_inviter',:'inviter',true);
INSERT INTO bricklab.admin_accounts(user_id) VALUES(:'admin');
SET LOCAL ROLE bricklab_app;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_ref_inviter'),true);
DO $$ BEGIN
 IF bricklab.referral_status()->>'enabled'<>'false' THEN RAISE EXCEPTION 'referrals active by default'; END IF;
 BEGIN PERFORM bricklab.referral_create_code();RAISE EXCEPTION 'unapproved program active';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF has_table_privilege(current_user,'bricklab.funnel_sessions','SELECT') OR has_table_privilege(current_user,'bricklab.referral_claims','SELECT') THEN RAISE EXCEPTION 'direct table read leaked'; END IF;
 PERFORM bricklab.funnel_record(repeat('a',64),1);
 PERFORM bricklab.funnel_record(repeat('a',64),2);
 PERFORM bricklab.funnel_record(repeat('a',64),2);
 PERFORM bricklab.funnel_record(repeat('b',64),4);
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT flags FROM bricklab.funnel_sessions WHERE token_hash=repeat('a',64))<>3 THEN RAISE EXCEPTION 'counter dedup failed'; END IF;
 IF EXISTS(SELECT 1 FROM bricklab.funnel_sessions WHERE token_hash=repeat('b',64)) THEN RAISE EXCEPTION 'event without consent session accepted'; END IF;
END $$;
SET LOCAL ROLE bricklab_app;
SELECT bricklab.funnel_revoke(repeat('a',64));
RESET ROLE;
INSERT INTO bricklab.referral_program(singleton,rules_text,rules_version,reward_days,monthly_cap,minimum_parts,enabled)
SELECT true,r,encode(sha256(convert_to(r,'UTF8')),'hex'),7,1,1,true FROM (SELECT repeat('Isolated referral rules. ',20) r) x;
SET LOCAL ROLE bricklab_app;
SELECT bricklab.referral_create_code() AS code \gset
SELECT set_config('bricklab.test_ref_code',:'code',true);
RESET ROLE;
INSERT INTO bricklab.users(email,display_name,password_hash,email_verified_at,created_at) VALUES('ref-friend-'||gen_random_uuid()||'@example.invalid','Invited friend','test',clock_timestamp(),clock_timestamp()) RETURNING id AS invited \gset
SELECT set_config('bricklab.test_ref_invited',:'invited',true);
INSERT INTO bricklab.projects(owner_id,name) VALUES(:'invited','Real build') RETURNING id AS project \gset
INSERT INTO bricklab.project_revisions(project_id,revision,author_id,document,created_at) VALUES(:'project',1,:'invited','{"format":"bricklab-3d","version":1,"name":"Real build","parts":[{"id":"a","design":"3702"}],"connections":[]}',clock_timestamp());
SET LOCAL ROLE bricklab_app;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_ref_invited'),true);
DO $$ DECLARE rules text:=bricklab.referral_status()->>'rulesVersion'; code text:=current_setting('bricklab.test_ref_code'); claim uuid; BEGIN
 BEGIN PERFORM bricklab.referral_claim(code,rules,false);RAISE EXCEPTION 'no consent';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 claim:=bricklab.referral_claim(code,rules,true);
 BEGIN PERFORM bricklab.referral_claim(code,rules,true);RAISE EXCEPTION 'duplicate claim';EXCEPTION WHEN unique_violation THEN NULL;END;
 BEGIN PERFORM bricklab.referral_review(claim,true,'Unauthorized');RAISE EXCEPTION 'non-admin reward';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM set_config('bricklab.test_ref_claim',claim::text,true);
END $$;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_ref_admin'),true);
SELECT bricklab.referral_review(current_setting('bricklab.test_ref_claim')::uuid,true,'Test verified');
DO $$ BEGIN
 BEGIN PERFORM bricklab.referral_review(current_setting('bricklab.test_ref_claim')::uuid,true,'Duplicate');RAISE EXCEPTION 'duplicate reward';EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL;END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM bricklab.funnel_sessions WHERE token_hash=repeat('a',64)) THEN RAISE EXCEPTION 'revoke failed'; END IF;
 IF (SELECT count(*) FROM bricklab.referral_rewards WHERE inviter_id=current_setting('bricklab.test_ref_inviter')::uuid)<>1 THEN RAISE EXCEPTION 'reward ledger missing'; END IF;
 IF (SELECT count(*) FROM bricklab.hub_promo_grants WHERE user_id=current_setting('bricklab.test_ref_inviter')::uuid AND expires_at-granted_at=interval '7 days')<>1 THEN RAISE EXCEPTION 'wrong promo grant'; END IF;
END $$;
ROLLBACK;
\echo Referral and funnel DB checks passed; all fixtures rolled back.
