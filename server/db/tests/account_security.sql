-- Run with the migration administrator against the isolated browser-test database.
-- Every fixture and every change is rolled back.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database()<>'bricklab_browser_test' THEN RAISE EXCEPTION 'wrong database'; END IF;
END $$;
INSERT INTO bricklab.users(email,display_name,password_hash)
 VALUES ('security-test-admin-'||gen_random_uuid()||'@example.invalid','Test admin','test-hash')
 RETURNING id AS test_admin \gset
INSERT INTO bricklab.users(email,display_name,password_hash)
 VALUES ('security-test-user-'||gen_random_uuid()||'@example.invalid','Test user','test-hash')
 RETURNING id AS test_user \gset
INSERT INTO bricklab.admin_accounts(user_id) VALUES (:'test_admin');
INSERT INTO bricklab.sessions(token_hash,user_id,expires_at)
 VALUES (repeat('a',32)||replace(gen_random_uuid()::text,'-',''),:'test_user',now()+interval '1 hour');
SELECT set_config('bricklab.test_admin',:'test_admin',true);
SELECT set_config('bricklab.test_user',:'test_user',true);
SET LOCAL ROLE bricklab_app;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_user'),true);
DO $$ BEGIN
 IF bricklab.is_admin() THEN RAISE EXCEPTION 'ordinary user got admin role'; END IF;
 IF has_table_privilege(current_user,'bricklab.admin_accounts','INSERT') OR has_table_privilege(current_user,'bricklab.admin_accounts','UPDATE') OR has_table_privilege(current_user,'bricklab.admin_accounts','DELETE') THEN RAISE EXCEPTION 'app can modify administrator grants'; END IF;
 IF has_column_privilege(current_user,'bricklab.users','blocked_at','UPDATE') THEN RAISE EXCEPTION 'app can bypass blocking function'; END IF;
 BEGIN
  PERFORM bricklab.admin_account_action(current_setting('bricklab.test_admin')::uuid,'block');
  RAISE EXCEPTION 'ordinary user could block account';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 IF EXISTS(SELECT 1 FROM bricklab.admin_audit) THEN RAISE EXCEPTION 'ordinary user can read audit'; END IF;
END $$;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_admin'),true);
DO $$ DECLARE target uuid:=current_setting('bricklab.test_user')::uuid; BEGIN
 IF NOT bricklab.is_admin() THEN RAISE EXCEPTION 'administrator role missing'; END IF;
 IF NOT bricklab.admin_account_action(target,'block') THEN RAISE EXCEPTION 'block failed'; END IF;
 IF NOT EXISTS(SELECT id FROM bricklab.users WHERE id=target AND blocked_at IS NOT NULL) THEN RAISE EXCEPTION 'blocked timestamp missing'; END IF;
 IF EXISTS(SELECT 1 FROM bricklab.sessions WHERE user_id=target) THEN RAISE EXCEPTION 'session was not revoked'; END IF;
 IF bricklab.admin_account_action(current_setting('bricklab.test_admin')::uuid,'block') THEN RAISE EXCEPTION 'administrator could block administrator'; END IF;
 IF NOT bricklab.admin_account_action(target,'unblock') THEN RAISE EXCEPTION 'unblock failed'; END IF;
 IF EXISTS(SELECT id FROM bricklab.users WHERE id=target AND blocked_at IS NOT NULL) THEN RAISE EXCEPTION 'unblock timestamp not cleared'; END IF;
 INSERT INTO bricklab.admin_audit(actor_id,action,target_id,reason)
 VALUES(current_setting('bricklab.test_admin')::uuid,'unblock',target,'transactional security test');
 IF NOT EXISTS(SELECT 1 FROM bricklab.admin_audit WHERE target_id=target) THEN RAISE EXCEPTION 'audit write failed'; END IF;
END $$;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_user'),true);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM bricklab.admin_audit WHERE target_id=current_setting('bricklab.test_user')::uuid) THEN RAISE EXCEPTION 'audit RLS leaked'; END IF;
END $$;
RESET ROLE;
-- Only the isolated migration administrator may appoint the studio owner.
INSERT INTO bricklab.timelapse_studio_owner(user_id) VALUES (:'test_admin')
 ON CONFLICT(singleton) DO UPDATE SET user_id=excluded.user_id;
SELECT set_config('bricklab.test_studio_username',(SELECT username FROM bricklab.users WHERE id=:'test_user'),true);
SET LOCAL ROLE bricklab_app;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_user'),true);
DO $$ BEGIN
 IF bricklab.timelapse_studio_role()<>'none' THEN RAISE EXCEPTION 'uninvited user gained studio access'; END IF;
 IF has_table_privilege(current_user,'bricklab.timelapse_studio_owner','INSERT') OR has_table_privilege(current_user,'bricklab.timelapse_studio_grants','INSERT') THEN RAISE EXCEPTION 'app can bypass studio grant functions'; END IF;
 BEGIN
  PERFORM bricklab.timelapse_studio_set(current_setting('bricklab.test_studio_username'),true);
  RAISE EXCEPTION 'ordinary user granted access';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_admin'),true);
DO $$ BEGIN
 IF bricklab.timelapse_studio_role()<>'owner' THEN RAISE EXCEPTION 'studio owner not recognized'; END IF;
 PERFORM bricklab.timelapse_studio_set(current_setting('bricklab.test_studio_username'),true);
 IF jsonb_array_length(bricklab.timelapse_studio_list())<>1 THEN RAISE EXCEPTION 'studio grant missing'; END IF;
END $$;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_user'),true);
DO $$ BEGIN
 IF bricklab.timelapse_studio_role()<>'editor' THEN RAISE EXCEPTION 'studio grant not effective'; END IF;
 BEGIN
  PERFORM bricklab.timelapse_studio_list();
  RAISE EXCEPTION 'guest can enumerate grants';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 BEGIN
  PERFORM bricklab.timelapse_studio_set(current_setting('bricklab.test_studio_username'),false);
  RAISE EXCEPTION 'guest can manage grants';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_admin'),true);
DO $$ BEGIN
 PERFORM bricklab.timelapse_studio_set(current_setting('bricklab.test_studio_username'),false);
 IF jsonb_array_length(bricklab.timelapse_studio_list())<>0 THEN RAISE EXCEPTION 'studio revoke failed'; END IF;
END $$;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_user'),true);
DO $$ BEGIN
 IF bricklab.timelapse_studio_role()<>'none' THEN RAISE EXCEPTION 'revoked studio access retained'; END IF;
END $$;
-- Control Center: guest isolation, administrator authorization and delayed deletion.
SELECT set_config('bricklab.user_id','',true);
DO $$ DECLARE ticket uuid; BEGIN
 IF bricklab.support_control('admin_list',repeat('a',64),'{}') IS NOT NULL THEN RAISE EXCEPTION 'guest got support admin access'; END IF;
 IF has_table_privilege(current_user,'bricklab.support_messages','SELECT') THEN RAISE EXCEPTION 'support messages directly readable'; END IF;
 ticket:=(bricklab.support_control('create',repeat('a',64),'{"category":"editor","language":"ru","body":"Как сохранить сборку?"}')->>'id')::uuid;
 IF ticket IS NULL THEN RAISE EXCEPTION 'guest support creation failed'; END IF;
 IF bricklab.support_control('thread',repeat('b',64),jsonb_build_object('id',ticket)) IS NOT NULL THEN RAISE EXCEPTION 'guest support leaked'; END IF;
 IF jsonb_array_length(bricklab.support_control('thread',repeat('a',64),jsonb_build_object('id',ticket))->'messages') IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'knowledge answer missing'; END IF;
 PERFORM set_config('bricklab.test_ticket',ticket::text,true);
END $$;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_user'),true);
DO $$ BEGIN
 IF bricklab.control_user('detail',current_setting('bricklab.test_admin')::uuid,'{}') IS NOT NULL THEN RAISE EXCEPTION 'user got CRM data'; END IF;
 IF bricklab.support_control('thread',repeat('a',64),jsonb_build_object('id',current_setting('bricklab.test_ticket'))) IS NOT NULL THEN RAISE EXCEPTION 'registered account got guest conversation'; END IF;
END $$;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_admin'),true);
DO $$ DECLARE ticket uuid:=current_setting('bricklab.test_ticket')::uuid; target uuid:=current_setting('bricklab.test_user')::uuid; BEGIN
 IF bricklab.support_control('admin_reply','',jsonb_build_object('id',ticket,'body','Operator reply','requestId','123'))->>'ok'<>'true' THEN RAISE EXCEPTION 'operator reply failed'; END IF;
 PERFORM bricklab.support_control('admin_reply','',jsonb_build_object('id',ticket,'body','Operator reply','requestId','123'));
 IF jsonb_array_length(bricklab.support_control('admin_thread','',jsonb_build_object('id',ticket))->'messages')<>3 THEN RAISE EXCEPTION 'duplicate Telegram reply'; END IF;
 IF bricklab.control_user('schedule_delete',current_setting('bricklab.test_admin')::uuid,'{"reason":"test"}') IS NOT NULL THEN RAISE EXCEPTION 'admin deletion allowed'; END IF;
 IF bricklab.control_user('schedule_delete',target,'{"reason":"test"}')->>'ok'<>'true' THEN RAISE EXCEPTION 'schedule deletion failed'; END IF;
 IF bricklab.admin_account_action(target,'unblock') THEN RAISE EXCEPTION 'deletion bypassed'; END IF;
 IF bricklab.control_user('finalize_delete',target,'{"reason":"test"}') IS NOT NULL THEN RAISE EXCEPTION 'premature final deletion'; END IF;
 IF bricklab.control_user('restore',target,'{"reason":"test"}')->>'ok'<>'true' THEN RAISE EXCEPTION 'restore failed'; END IF;
 IF EXISTS(SELECT 1 FROM bricklab.users WHERE id=target AND blocked_at IS NOT NULL) THEN RAISE EXCEPTION 'restore did not unblock'; END IF;
END $$;
-- CRM filters before pagination and never exposes private credentials.
RESET ROLE;
INSERT INTO bricklab.users(email,display_name,password_hash,created_at,blocked_at)
 SELECT 'crm-pagination-fixture-'||gen_random_uuid()||'@example.invalid','CRM pagination fixture','test-hash',now()-make_interval(mins=>n),CASE WHEN n>=32 THEN now() END
 FROM generate_series(1,35) AS g(n);
SET LOCAL ROLE bricklab_app;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_user'),true);
DO $$ BEGIN
 PERFORM bricklab.control_seen();
 IF bricklab.control_crm_list('{}','[]') IS NOT NULL OR bricklab.control_crm_detail(current_setting('bricklab.test_admin')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'CRM access leaked'; END IF;
 IF has_table_privilege(current_user,'bricklab.control_last_seen','SELECT') THEN RAISE EXCEPTION 'presence table exposed'; END IF;
END $$;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_admin'),true);
DO $$ DECLARE target uuid:=current_setting('bricklab.test_user')::uuid; result jsonb; BEGIN
 result:=bricklab.control_crm_list(jsonb_build_object('q',target::text,'presence','online','plan','free'),jsonb_build_array(target));
 IF (result->>'total')::int IS DISTINCT FROM 1 OR result->'items'->0->>'id' IS DISTINCT FROM target::text THEN RAISE EXCEPTION 'combined CRM filter failed'; END IF;
 IF result->'items'->0 ? 'password_hash' THEN RAISE EXCEPTION 'CRM credential leak'; END IF;
 result:=bricklab.control_crm_list(jsonb_build_object('q',target::text,'offset',30),'[]');
 IF (result->>'total')::int IS DISTINCT FROM 1 OR jsonb_array_length(result->'items') IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'CRM pagination failed'; END IF;
 IF bricklab.control_crm_detail(target)->>'lastSeen' IS NULL THEN RAISE EXCEPTION 'CRM last seen missing'; END IF;
 IF bricklab.control_crm_detail(target) ? 'password_hash' THEN RAISE EXCEPTION 'CRM detail credential leak'; END IF;
 result:=bricklab.control_crm_list('{"q":"crm-pagination-fixture","status":"blocked","sort":"newest","limit":20}','[]');
 IF (result->>'total')::int IS DISTINCT FROM 4 OR jsonb_array_length(result->'items') IS DISTINCT FROM 4 THEN RAISE EXCEPTION 'CRM filter must apply before pagination'; END IF;
 result:=bricklab.control_crm_list('{"q":"crm-pagination-fixture","status":"active","sort":"newest","limit":20,"offset":20}','[]');
 IF (result->>'total')::int IS DISTINCT FROM 31 OR jsonb_array_length(result->'items') IS DISTINCT FROM 11 OR result->>'nextOffset' IS NOT NULL THEN RAISE EXCEPTION 'CRM second page incorrect'; END IF;
 IF bricklab.control_user('schedule_delete',target,'{"reason":"CRM deletion filter"}')->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'CRM deletion fixture failed'; END IF;
 result:=bricklab.control_crm_list(jsonb_build_object('q',target::text,'status','deletion','presence','offline'),jsonb_build_array(target));
 IF (result->>'total')::int IS DISTINCT FROM 1 OR result->'items'->0->>'online' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'CRM deletion status or blocked online filtering failed'; END IF;
 IF bricklab.control_user('restore',target,'{"reason":"CRM restore"}')->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'CRM restore fixture failed'; END IF;
END $$;
ROLLBACK;
\echo Account security DB assertions passed; all fixtures rolled back.
