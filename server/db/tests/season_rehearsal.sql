-- Isolated, transactional rehearsal security and immutable snapshot regression.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database()<>'bricklab_browser_test' THEN RAISE EXCEPTION 'wrong database'; END IF;
END $$;
INSERT INTO bricklab.users(email,display_name,password_hash)
 VALUES ('season-admin-'||gen_random_uuid()||'@example.invalid','Season admin','test-hash') RETURNING id AS test_admin \gset
INSERT INTO bricklab.users(email,display_name,password_hash)
 VALUES ('season-other-admin-'||gen_random_uuid()||'@example.invalid','Other admin','test-hash') RETURNING id AS test_other_admin \gset
INSERT INTO bricklab.users(email,display_name,password_hash)
 VALUES ('season-user-'||gen_random_uuid()||'@example.invalid','Ordinary user','test-hash') RETURNING id AS test_user \gset
INSERT INTO bricklab.admin_accounts(user_id) VALUES (:'test_admin'),(:'test_other_admin');
SELECT set_config('bricklab.test_admin',:'test_admin',true),set_config('bricklab.test_other_admin',:'test_other_admin',true),set_config('bricklab.test_user',:'test_user',true);
SET LOCAL ROLE bricklab_app;
DO $$
DECLARE
 admin uuid:=current_setting('bricklab.test_admin')::uuid;
 other_admin uuid:=current_setting('bricklab.test_other_admin')::uuid;
 member uuid:=current_setting('bricklab.test_user')::uuid;
 project uuid; other_project uuid; entry uuid; doc jsonb:='{"format":"bricklab-3d","version":1,"name":"Original","parts":[{"id":"a","design":"3702"}],"connections":[]}'::jsonb;
BEGIN
 PERFORM set_config('bricklab.user_id',member::text,true);
 INSERT INTO bricklab.projects(owner_id,name) VALUES(member,'Other') RETURNING id INTO other_project;
 INSERT INTO bricklab.project_revisions(project_id,revision,author_id,document) VALUES(other_project,1,member,doc);
 IF has_table_privilege(current_user,'bricklab.season_rehearsal_entries','SELECT') OR has_table_privilege(current_user,'bricklab.season_rehearsal_entries','INSERT') OR has_table_privilege(current_user,'bricklab.season_rehearsal_entries','UPDATE') OR has_table_privilege(current_user,'bricklab.season_rehearsal_audit','SELECT') THEN RAISE EXCEPTION 'direct privileges leaked'; END IF;
 BEGIN
  PERFORM bricklab.season_rehearsal_list();
  RAISE EXCEPTION 'ordinary user can list rehearsal entries';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 BEGIN
  PERFORM bricklab.season_rehearsal_submit(other_project,1,'draft-1');
  RAISE EXCEPTION 'ordinary user can submit';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 PERFORM set_config('bricklab.user_id',admin::text,true);
 INSERT INTO bricklab.projects(owner_id,name) VALUES(admin,'Original') RETURNING id INTO project;
 INSERT INTO bricklab.project_revisions(project_id,revision,author_id,document) VALUES(project,1,admin,doc);
 BEGIN
  PERFORM bricklab.season_rehearsal_submit(other_project,1,'draft-1');
  RAISE EXCEPTION 'administrator can snapshot someone else';
 EXCEPTION WHEN no_data_found THEN NULL;
 END;
 BEGIN
  PERFORM bricklab.season_rehearsal_submit(project,1,'wrong');
  RAISE EXCEPTION 'wrong rules version accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;
 END;
 entry:=bricklab.season_rehearsal_submit(project,1,'draft-1');
 IF entry IS DISTINCT FROM bricklab.season_rehearsal_submit(project,1,'draft-1') THEN RAISE EXCEPTION 'submission not idempotent'; END IF;
 INSERT INTO bricklab.project_revisions(project_id,revision,author_id,document) VALUES(project,2,admin,jsonb_set(doc,'{name}','"Changed"'));
 IF bricklab.season_rehearsal_snapshot(entry) IS DISTINCT FROM doc THEN RAISE EXCEPTION 'snapshot changed'; END IF;
 IF jsonb_array_length(bricklab.season_rehearsal_list())<>1 THEN RAISE EXCEPTION 'unexpected list length'; END IF;
 BEGIN
  PERFORM bricklab.season_rehearsal_review(entry,'score',401,250,200,150,'');
  RAISE EXCEPTION 'out-of-range score accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;
 END;
 PERFORM bricklab.season_rehearsal_review(entry,'score',400,250,200,150,'Test score');
 IF (bricklab.season_rehearsal_list()->0->'scores'->>'functionality')::integer<>400 THEN RAISE EXCEPTION 'score missing'; END IF;
 PERFORM set_config('bricklab.user_id',other_admin::text,true);
 IF jsonb_array_length(bricklab.season_rehearsal_list())<>0 THEN RAISE EXCEPTION 'other administrator list leak'; END IF;
 BEGIN
  PERFORM bricklab.season_rehearsal_snapshot(entry);
  RAISE EXCEPTION 'other administrator snapshot leak';
 EXCEPTION WHEN no_data_found THEN NULL;
 END;
 BEGIN
  PERFORM bricklab.season_rehearsal_review(entry,'withdraw',NULL,NULL,NULL,NULL,'');
  RAISE EXCEPTION 'other administrator can review';
 EXCEPTION WHEN no_data_found THEN NULL;
 END;
 PERFORM set_config('bricklab.user_id',admin::text,true);
 PERFORM bricklab.season_rehearsal_review(entry,'withdraw',NULL,NULL,NULL,NULL,'');
 BEGIN
  PERFORM bricklab.season_rehearsal_review(entry,'score',400,250,200,150,'');
  RAISE EXCEPTION 'withdrawn entry can be scored';
 EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL;
 END;
 PERFORM set_config('bricklab.test_entry',entry::text,true);
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM bricklab.season_rehearsal_audit WHERE entry_id=current_setting('bricklab.test_entry')::uuid)<>3 THEN RAISE EXCEPTION 'missing audit records'; END IF;
END $$;
ROLLBACK;
\echo Season rehearsal DB assertions passed; all fixtures rolled back.
