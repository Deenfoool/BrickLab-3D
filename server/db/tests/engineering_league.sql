-- Run only against the isolated release database; all fixtures are rolled back.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database()<>'bricklab_browser_test' THEN RAISE EXCEPTION 'wrong database'; END IF; END $$;
INSERT INTO bricklab.users(email,display_name,password_hash,email_verified_at) VALUES('league-admin-'||gen_random_uuid()||'@example.invalid','League admin','test',now()) RETURNING id AS admin \gset
INSERT INTO bricklab.users(email,display_name,password_hash,email_verified_at) VALUES('league-user-'||gen_random_uuid()||'@example.invalid','Builder A','test',now()) RETURNING id AS member \gset
INSERT INTO bricklab.users(email,display_name,password_hash,email_verified_at) VALUES('league-user-'||gen_random_uuid()||'@example.invalid','Builder B','test',now()) RETURNING id AS other \gset
INSERT INTO bricklab.admin_accounts(user_id) VALUES(:'admin');
INSERT INTO bricklab.public_profiles(user_id,display_name,visible) VALUES(:'member','Builder A',true),(:'other','Builder B',true) ON CONFLICT(user_id) DO UPDATE SET visible=true;
INSERT INTO bricklab.projects(owner_id,name) VALUES(:'member','Original A') RETURNING id AS project \gset
INSERT INTO bricklab.projects(owner_id,name) VALUES(:'other','Original B') RETURNING id AS other_project \gset
INSERT INTO bricklab.project_revisions(project_id,revision,author_id,document) VALUES
(:'project',1,:'member','{"format":"bricklab-3d","version":1,"name":"Original A","parts":[{"id":"a","design":"3702"}],"connections":[]}'),
(:'other_project',1,:'other','{"format":"bricklab-3d","version":1,"name":"Original B","parts":[{"id":"b","design":"3703"}],"connections":[]}');
SELECT set_config('bricklab.test_league_admin',:'admin',true),set_config('bricklab.test_league_member',:'member',true),set_config('bricklab.test_league_other',:'other',true),set_config('bricklab.test_league_project',:'project',true),set_config('bricklab.test_league_other_project',:'other_project',true);
SET LOCAL ROLE bricklab_app;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_league_member'),true);
DO $$ BEGIN
 IF bricklab.engineering_status('season-01')->>'phase'<>'draft' THEN RAISE EXCEPTION 'migration opened real season'; END IF;
 IF has_table_privilege(current_user,'bricklab.engineering_entries','SELECT') OR has_table_privilege(current_user,'bricklab.engineering_seasons','INSERT') OR has_function_privilege(current_user,'bricklab.engineering_issue_rewards(text,uuid)','EXECUTE') THEN RAISE EXCEPTION 'direct privileges leaked'; END IF;
 BEGIN
  PERFORM bricklab.engineering_submit('season-01',current_setting('bricklab.test_league_project')::uuid,1,repeat('0',64),'test',true);
  RAISE EXCEPTION 'draft accepted entries';
 EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 BEGIN
  PERFORM bricklab.engineering_admin_list('season-01',0);
  RAISE EXCEPTION 'non-admin can inspect entries';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
INSERT INTO bricklab.engineering_seasons(id,rules_text,rules_version,organizer_approval,starts_at,closes_at,appeals_at,results_at,payout_due_at,prize_rub,award_badges,award_plus)
SELECT 'season-01',r,encode(sha256(convert_to(r,'UTF8')),'hex'),'Isolated fixture only',now()-interval '2 days',now()+interval '1 day',now()+interval '2 days',now()+interval '3 days',now()+interval '4 days',1000,true,true FROM (SELECT repeat('Isolated test rules. ',20) r) x;
SET LOCAL ROLE bricklab_app;
DO $$ DECLARE
 member uuid:=current_setting('bricklab.test_league_member')::uuid;
 other uuid:=current_setting('bricklab.test_league_other')::uuid;
 admin uuid:=current_setting('bricklab.test_league_admin')::uuid;
 p uuid:=current_setting('bricklab.test_league_project')::uuid;
 q uuid:=current_setting('bricklab.test_league_other_project')::uuid;
 rules text:=bricklab.engineering_status('season-01')->>'rulesVersion';
 a uuid; b uuid;
BEGIN
 PERFORM set_config('bricklab.user_id',member::text,true);
 BEGIN
  PERFORM bricklab.engineering_submit('season-01',p,1,rules,'No consent',false);
  RAISE EXCEPTION 'attestation bypass';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
  PERFORM bricklab.engineering_submit('season-01',q,1,rules,'Not mine',true);
  RAISE EXCEPTION 'foreign project accepted';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 a:=bricklab.engineering_submit_public('season-01',p,1,rules,'A mechanism',true,true,NULL);
 IF a IS DISTINCT FROM bricklab.engineering_submit('season-01',p,1,rules,'A mechanism',true) THEN RAISE EXCEPTION 'replay created duplicate'; END IF;
 BEGIN
  PERFORM bricklab.engineering_submit('season-01',p,1,rules,'Different description',true);
  RAISE EXCEPTION 'second entry accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 IF jsonb_array_length(bricklab.engineering_gallery('season-01',0))<>0 THEN RAISE EXCEPTION 'unreviewed entry public'; END IF;
 BEGIN
  PERFORM bricklab.engineering_admit('season-01',a);
  RAISE EXCEPTION 'member admitted their own entry';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('bricklab.user_id',other::text,true);
 b:=bricklab.engineering_submit('season-01',q,1,rules,'B mechanism',true);
 IF bricklab.engineering_mine('season-01')->>'id'<>b::text THEN RAISE EXCEPTION 'wrong private entry'; END IF;
 PERFORM set_config('bricklab.user_id',admin::text,true);
 PERFORM bricklab.engineering_admit('season-01',a);
 PERFORM bricklab.engineering_admit('season-01',a);
 IF jsonb_array_length(bricklab.engineering_gallery('season-01',0))<>1 OR bricklab.engineering_gallery('season-01',0)->0->>'scoreVisible'<>'false' THEN RAISE EXCEPTION 'admitted gallery incorrect'; END IF;
 IF bricklab.admin_grant_achievement(member,'leagueSeason01Champion','Test bypass') THEN RAISE EXCEPTION 'exclusive medal granted early'; END IF;
 BEGIN
  PERFORM bricklab.engineering_review('season-01',a,'score',400,250,200,150,'Too early',NULL);
  RAISE EXCEPTION 'early review accepted';
 EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 PERFORM set_config('bricklab.test_league_a',a::text,true);PERFORM set_config('bricklab.test_league_b',b::text,true);
END $$;
RESET ROLE;
SELECT bricklab.prepare_community_telegram();
SELECT bricklab.prepare_community_telegram();
DO $$ BEGIN
 IF (SELECT count(*) FROM bricklab.community_telegram_outbox WHERE kind='entry')<>1 THEN RAISE EXCEPTION 'entry queue not idempotent or consent missing'; END IF;
 IF (SELECT count(*) FROM bricklab.community_telegram_outbox WHERE kind='reminder1')<>1 THEN RAISE EXCEPTION 'reminder not queued once'; END IF;
END $$;
INSERT INTO bricklab.project_revisions(project_id,revision,author_id,document) VALUES(:'project',2,:'member','{"format":"bricklab-3d","version":1,"name":"Changed","parts":[],"connections":[]}');
UPDATE bricklab.engineering_seasons SET closes_at=now()-interval '1 hour' WHERE id='season-01';
SET LOCAL ROLE bricklab_app;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_league_admin'),true);
DO $$ DECLARE a uuid:=current_setting('bricklab.test_league_a')::uuid; b uuid:=current_setting('bricklab.test_league_b')::uuid; BEGIN
 IF bricklab.engineering_snapshot('season-01',a)->>'name'<>'Original A' THEN RAISE EXCEPTION 'snapshot mutated'; END IF;
 PERFORM bricklab.engineering_review('season-01',a,'score',400,200,200,150,'A score',NULL);
 PERFORM bricklab.engineering_review('season-01',b,'score',350,250,200,150,'B score',NULL);
 BEGIN
  PERFORM bricklab.engineering_finalize('season-01');
  RAISE EXCEPTION 'early finalization accepted';
 EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF bricklab.engineering_gallery('season-01',0)->0->>'functionality' IS NOT NULL THEN RAISE EXCEPTION 'score leaked before appeals'; END IF;
END $$;
UPDATE bricklab.engineering_seasons SET appeals_at=now()-interval '30 minutes' WHERE id='season-01';
SET LOCAL ROLE bricklab_app;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_league_other'),true);
SELECT bricklab.engineering_participant_action('season-01','appeal','Please review appearance');
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_league_admin'),true);
SELECT bricklab.engineering_review('season-01',current_setting('bricklab.test_league_b')::uuid,'score',350,250,200,150,'Confirmed score','Appeal reviewed');
RESET ROLE;
UPDATE bricklab.engineering_seasons SET results_at=now()-interval '10 minutes' WHERE id='season-01';
SET LOCAL ROLE bricklab_app;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_league_admin'),true);
SELECT bricklab.engineering_finalize('season-01');
SELECT bricklab.engineering_finalize('season-01');
DO $$ BEGIN
 IF bricklab.engineering_status('season-01')->>'phase'<>'finished' THEN RAISE EXCEPTION 'not finalized'; END IF;
 IF bricklab.engineering_gallery('season-01',0)->0->>'id'<>current_setting('bricklab.test_league_a') THEN RAISE EXCEPTION 'tie break incorrect'; END IF;
 PERFORM bricklab.engineering_record_payment('season-01','Test record only');
 IF bricklab.engineering_status('season-01')->>'paid'<>'true' THEN RAISE EXCEPTION 'payment record missing'; END IF;
END $$;
SELECT set_config('bricklab.user_id',current_setting('bricklab.test_league_member'),true);
DO $$ BEGIN
 IF NOT bricklab.equip_achievement_style('season-champion') THEN RAISE EXCEPTION 'winner frame unavailable'; END IF;
 IF (SELECT count(*) FROM bricklab.hub_promo_grants)<>1 THEN RAISE EXCEPTION 'duplicate or missing prize'; END IF;
 IF (SELECT count(*) FROM bricklab.workshop_awards WHERE award IN ('leagueSeason01Participant','leagueSeason01Champion'))<>2 THEN RAISE EXCEPTION 'winner awards missing'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM bricklab.hub_promo_grants WHERE user_id=current_setting('bricklab.test_league_member')::uuid AND expires_at-granted_at=interval '90 days')<>1 THEN RAISE EXCEPTION 'wrong prize duration'; END IF;
 IF (SELECT count(*) FROM bricklab.notification_outbox WHERE kind='engineering_entry' AND payload='{}'::jsonb)<>2 THEN RAISE EXCEPTION 'entry notice mismatch'; END IF;
 IF (SELECT count(*) FROM bricklab.notification_outbox WHERE kind='engineering_finalized')<>1 THEN RAISE EXCEPTION 'duplicate final notice'; END IF;
END $$;
SELECT bricklab.prepare_community_telegram();
SELECT bricklab.prepare_community_telegram();
DO $$ BEGIN
 IF (SELECT count(*) FROM bricklab.community_telegram_outbox WHERE kind='results')<>1 THEN RAISE EXCEPTION 'results queue duplicated'; END IF;
 IF (SELECT count(*) FROM bricklab.community_telegram_outbox WHERE kind='winner')<>1 THEN RAISE EXCEPTION 'winner consent mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM bricklab.community_telegram_outbox WHERE kind='reminder1' AND bricklab.community_telegram_payload(id) IS NOT NULL) THEN RAISE EXCEPTION 'expired reminder still public'; END IF;
END $$;
ROLLBACK;
\echo Engineering League DB checks passed; all fixtures rolled back.
