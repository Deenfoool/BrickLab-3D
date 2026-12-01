-- Real contest storage is intentionally empty after migration. Only the migration
-- administrator may create an approved season; there is no HTTP activation route.
CREATE TABLE bricklab.engineering_seasons (
 id text PRIMARY KEY CHECK (id ~ '^season-[0-9]{2,6}$'),
 rules_text text NOT NULL CHECK (length(rules_text) BETWEEN 200 AND 30000),
 rules_version text NOT NULL CHECK (rules_version=encode(sha256(convert_to(rules_text,'UTF8')),'hex')),
 organizer_approval text NOT NULL CHECK (length(trim(organizer_approval)) BETWEEN 1 AND 500),
 starts_at timestamptz NOT NULL,
 closes_at timestamptz NOT NULL,
 appeals_at timestamptz NOT NULL,
 results_at timestamptz NOT NULL,
 payout_due_at timestamptz NOT NULL,
 prize_rub integer NOT NULL CHECK (prize_rub>0),
 award_badges boolean NOT NULL DEFAULT false,
 award_plus boolean NOT NULL DEFAULT false,
 approved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 finalized_at timestamptz,
 paid_at timestamptz,
 payout_note text CHECK (length(payout_note)<=500),
 CHECK (starts_at<closes_at AND closes_at<appeals_at AND appeals_at<results_at AND results_at<payout_due_at)
);
CREATE TABLE bricklab.engineering_entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 season_id text NOT NULL REFERENCES bricklab.engineering_seasons(id),
 owner_id uuid REFERENCES bricklab.users(id) ON DELETE SET NULL,
 project_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0),
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
 description text NOT NULL CHECK(length(description) BETWEEN 1 AND 1000),
 author_label text NOT NULL CHECK(length(author_label) BETWEEN 1 AND 80),
 document jsonb NOT NULL CHECK(octet_length(document::text)<=4194304),
 document_hash text NOT NULL,
 rules_version text NOT NULL,
 submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','scored','rejected','withdrawn')),
 functionality integer CHECK(functionality BETWEEN 0 AND 400),
 complexity integer CHECK(complexity BETWEEN 0 AND 250),
 originality integer CHECK(originality BETWEEN 0 AND 200),
 appearance integer CHECK(appearance BETWEEN 0 AND 150),
 note text NOT NULL DEFAULT '' CHECK(length(note)<=500),
 appeal text CHECK(length(appeal) BETWEEN 1 AND 1000),
 appeal_reply text CHECK(length(appeal_reply) BETWEEN 1 AND 500),
 rank integer CHECK(rank>0),
 UNIQUE(season_id,owner_id),
 UNIQUE(season_id,document_hash),
 UNIQUE(season_id,rank),
 CHECK ((state='scored' AND functionality IS NOT NULL AND complexity IS NOT NULL AND originality IS NOT NULL AND appearance IS NOT NULL)
 OR (state<>'scored' AND functionality IS NULL AND complexity IS NULL AND originality IS NULL AND appearance IS NULL))
);
CREATE TABLE bricklab.engineering_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 season_id text NOT NULL REFERENCES bricklab.engineering_seasons(id),
 entry_id uuid REFERENCES bricklab.engineering_entries(id) ON DELETE SET NULL,
 actor_id uuid REFERENCES bricklab.users(id) ON DELETE SET NULL,
 action text NOT NULL,
 detail jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON bricklab.engineering_seasons,bricklab.engineering_entries,bricklab.engineering_audit FROM PUBLIC,bricklab_app;
CREATE FUNCTION bricklab.engineering_actor(p_admin boolean DEFAULT false) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=nullif(current_setting('bricklab.user_id',true),'')::uuid;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM bricklab.users u WHERE u.id=actor AND u.blocked_at IS NULL
 AND (NOT p_admin OR EXISTS(SELECT 1 FROM bricklab.admin_accounts a WHERE a.user_id=actor))) THEN
  RAISE EXCEPTION 'access denied' USING ERRCODE='42501';
 END IF;
 RETURN actor;
END $$;
CREATE FUNCTION bricklab.engineering_status(p_season text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
 SELECT coalesce((SELECT jsonb_build_object('id',s.id,'approved',true,'rulesVersion',s.rules_version,'rulesText',s.rules_text,
  'start',s.starts_at,'close',s.closes_at,'appeals',s.appeals_at,'result',s.results_at,'payout',s.payout_due_at,
  'prizeRub',s.prize_rub,'awardBadges',s.award_badges,'awardPlus',s.award_plus,'paid',s.paid_at IS NOT NULL,
  'winner',(SELECT jsonb_build_object('title',e.title,'author',e.author_label) FROM bricklab.engineering_entries e JOIN bricklab.public_profiles p ON p.user_id=e.owner_id AND p.visible JOIN bricklab.users u ON u.id=e.owner_id AND u.blocked_at IS NULL WHERE e.season_id=s.id AND e.rank=1 AND s.finalized_at IS NOT NULL),
  'phase',CASE WHEN s.finalized_at IS NOT NULL THEN 'finished' WHEN statement_timestamp()<s.starts_at THEN 'scheduled'
  WHEN statement_timestamp()<s.closes_at THEN 'submissions' WHEN statement_timestamp()<s.appeals_at THEN 'review'
  WHEN statement_timestamp()<s.results_at THEN 'appeals' ELSE 'final_review' END,
  'entries',(SELECT count(*) FROM bricklab.engineering_entries e WHERE e.season_id=s.id AND e.state='scored' AND e.owner_id IS NOT NULL))
 FROM bricklab.engineering_seasons s WHERE s.id=p_season),jsonb_build_object('id',p_season,'approved',false,'phase','draft'))
$$;
CREATE FUNCTION bricklab.engineering_submit(p_season text,p_project uuid,p_revision integer,p_rules text,p_description text,p_attested boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor(); s bricklab.engineering_seasons%ROWTYPE; doc jsonb; label text; result uuid; fingerprint text; existing bricklab.engineering_entries%ROWTYPE;
BEGIN
 SELECT * INTO s FROM bricklab.engineering_seasons WHERE id=p_season FOR UPDATE;
 IF NOT FOUND OR s.finalized_at IS NOT NULL OR clock_timestamp()<s.starts_at OR clock_timestamp()>=s.closes_at THEN RAISE EXCEPTION 'entries closed' USING ERRCODE='55000'; END IF;
 IF p_attested IS DISTINCT FROM true OR p_rules IS DISTINCT FROM s.rules_version OR p_revision IS NULL OR p_revision<1 OR p_description IS NULL OR length(trim(p_description)) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'invalid submission' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM bricklab.admin_accounts WHERE user_id=actor) OR NOT EXISTS(SELECT 1 FROM bricklab.users WHERE id=actor AND blocked_at IS NULL AND email_verified_at IS NOT NULL) THEN RAISE EXCEPTION 'ineligible' USING ERRCODE='42501'; END IF;
 SELECT display_name INTO label FROM bricklab.public_profiles WHERE user_id=actor AND visible;
 IF label IS NULL THEN RAISE EXCEPTION 'public profile required' USING ERRCODE='42501'; END IF;
 SELECT * INTO existing FROM bricklab.engineering_entries WHERE season_id=p_season AND owner_id=actor;
 IF FOUND THEN
  IF existing.project_id=p_project AND existing.revision=p_revision AND existing.description=trim(p_description) AND existing.rules_version=p_rules AND existing.state<>'withdrawn' THEN RETURN existing.id; END IF;
  RAISE EXCEPTION 'one entry per person' USING ERRCODE='23505';
 END IF;
 SELECT r.document INTO doc FROM bricklab.projects p JOIN bricklab.project_revisions r ON r.project_id=p.id
 WHERE p.owner_id=actor AND p.id=p_project AND r.revision=p_revision;
 IF doc IS NULL THEN RAISE EXCEPTION 'not found' USING ERRCODE='P0002'; END IF;
 IF doc->>'format' IS DISTINCT FROM 'bricklab-3d' OR doc->>'version' IS DISTINCT FROM '1'
 OR jsonb_typeof(doc->'parts') IS DISTINCT FROM 'array' OR jsonb_typeof(doc->'connections') IS DISTINCT FROM 'array'
 OR length(trim(coalesce(doc->>'name',''))) NOT BETWEEN 1 AND 120 OR doc ? 'communityOrigin' THEN RAISE EXCEPTION 'invalid original document' USING ERRCODE='22023'; END IF;
 IF jsonb_array_length(doc->'parts')=0 OR octet_length(doc::text)>4194304 THEN RAISE EXCEPTION 'invalid document' USING ERRCODE='22023'; END IF;
 fingerprint:=encode(sha256(convert_to(jsonb_build_object('parts',doc->'parts','connections',doc->'connections')::text,'UTF8')),'hex');
 INSERT INTO bricklab.engineering_entries(season_id,owner_id,project_id,revision,title,description,author_label,document,document_hash,rules_version)
 VALUES(p_season,actor,p_project,p_revision,trim(doc->>'name'),trim(p_description),label,doc,fingerprint,p_rules) RETURNING id INTO result;
 INSERT INTO bricklab.engineering_audit(season_id,entry_id,actor_id,action,detail) VALUES(p_season,result,actor,'submit',jsonb_build_object('rulesVersion',p_rules,'eligibilityAndRightsAttested',true));
 RETURN result;
END $$;
CREATE FUNCTION bricklab.engineering_mine(p_season text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor(); result jsonb;
BEGIN
 SELECT jsonb_build_object('id',e.id,'title',e.title,'revision',e.revision,'state',e.state,'note',e.note,'appeal',e.appeal,'appealReply',e.appeal_reply,'rank',e.rank,
 'scores',CASE WHEN e.state='scored' THEN jsonb_build_object('functionality',e.functionality,'complexity',e.complexity,'originality',e.originality,'appearance',e.appearance) END)
 INTO result FROM bricklab.engineering_entries e WHERE e.season_id=p_season AND e.owner_id=actor;
 RETURN result;
END $$;
CREATE FUNCTION bricklab.engineering_participant_action(p_season text,p_action text,p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor(); s bricklab.engineering_seasons%ROWTYPE; e bricklab.engineering_entries%ROWTYPE;
BEGIN
 SELECT * INTO s FROM bricklab.engineering_seasons WHERE id=p_season FOR UPDATE;
 IF NOT FOUND OR s.finalized_at IS NOT NULL THEN RAISE EXCEPTION 'closed' USING ERRCODE='55000'; END IF;
 SELECT * INTO e FROM bricklab.engineering_entries WHERE season_id=p_season AND owner_id=actor FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE='P0002'; END IF;
 IF p_action='withdraw' AND e.state<>'withdrawn' THEN
  UPDATE bricklab.engineering_entries SET state='withdrawn',functionality=NULL,complexity=NULL,originality=NULL,appearance=NULL WHERE id=e.id;
 ELSIF p_action='appeal' AND clock_timestamp()>=s.appeals_at AND clock_timestamp()<s.results_at AND e.state IN ('scored','rejected') AND e.appeal IS NULL AND length(trim(p_note)) BETWEEN 1 AND 1000 THEN
  UPDATE bricklab.engineering_entries SET appeal=trim(p_note) WHERE id=e.id;
 ELSE RAISE EXCEPTION 'action unavailable' USING ERRCODE='55000'; END IF;
 INSERT INTO bricklab.engineering_audit(season_id,entry_id,actor_id,action) VALUES(p_season,e.id,actor,p_action);
END $$;
CREATE FUNCTION bricklab.engineering_gallery(p_season text,p_offset integer DEFAULT 0) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (
 SELECT e.id,e.title,e.description,e.author_label AS author,e.rank,e.functionality,e.complexity,e.originality,e.appearance,
 e.functionality+e.complexity+e.originality+e.appearance AS total,
 (SELECT b.public_id FROM bricklab.public_builds b WHERE b.project_id=e.project_id AND b.author_id=p.public_id AND b.revision=e.revision AND b.document=e.document LIMIT 1) AS "buildId"
 FROM bricklab.engineering_entries e JOIN bricklab.engineering_seasons s ON s.id=e.season_id
 JOIN bricklab.public_profiles p ON p.user_id=e.owner_id AND p.visible JOIN bricklab.users u ON u.id=e.owner_id AND u.blocked_at IS NULL
 WHERE e.season_id=p_season AND e.state='scored' AND (s.finalized_at IS NOT NULL OR statement_timestamp()>=s.appeals_at)
 ORDER BY e.rank NULLS LAST,total DESC,e.functionality DESC,e.originality DESC,e.complexity DESC,e.appearance DESC,e.submitted_at,e.id
 LIMIT 50 OFFSET greatest(0,least(coalesce(p_offset,0),10000))
 ) x
$$;
CREATE FUNCTION bricklab.engineering_admin_list(p_season text,p_offset integer DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor(true); result jsonb;
BEGIN
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO result FROM (
 SELECT id,owner_id AS "ownerId",title,description,author_label AS author,revision,state,note,appeal,appeal_reply AS "appealReply",rank,submitted_at AS "submittedAt",
 CASE WHEN state='scored' THEN jsonb_build_object('functionality',functionality,'complexity',complexity,'originality',originality,'appearance',appearance) END AS scores
 FROM bricklab.engineering_entries WHERE season_id=p_season ORDER BY submitted_at,id LIMIT 50 OFFSET greatest(0,least(coalesce(p_offset,0),10000))
 ) x;
 RETURN result;
END $$;
CREATE FUNCTION bricklab.engineering_snapshot(p_season text,p_entry uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor(true); result jsonb;
BEGIN
 SELECT document INTO result FROM bricklab.engineering_entries WHERE season_id=p_season AND id=p_entry AND state<>'withdrawn';
 IF result IS NULL THEN RAISE EXCEPTION 'not found' USING ERRCODE='P0002'; END IF;
 RETURN result;
END $$;
CREATE FUNCTION bricklab.engineering_review(p_season text,p_entry uuid,p_action text,p_f integer,p_c integer,p_o integer,p_a integer,p_note text,p_reply text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor(true); s bricklab.engineering_seasons%ROWTYPE; e bricklab.engineering_entries%ROWTYPE;
BEGIN
 SELECT * INTO s FROM bricklab.engineering_seasons WHERE id=p_season FOR UPDATE;
 IF NOT FOUND OR s.finalized_at IS NOT NULL OR clock_timestamp()<s.closes_at THEN RAISE EXCEPTION 'review closed' USING ERRCODE='55000'; END IF;
 SELECT * INTO e FROM bricklab.engineering_entries WHERE season_id=p_season AND id=p_entry FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE='P0002'; END IF;
 IF e.state='withdrawn' OR (clock_timestamp()>=s.appeals_at AND (e.appeal IS NULL OR e.appeal_reply IS NOT NULL) AND NOT (p_action='reject' AND NOT EXISTS(SELECT 1 FROM bricklab.users u JOIN bricklab.public_profiles p ON p.user_id=u.id AND p.visible WHERE u.id=e.owner_id AND u.blocked_at IS NULL))) THEN RAISE EXCEPTION 'review closed' USING ERRCODE='55000'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('score','reject') OR p_note IS NULL OR length(trim(p_note)) NOT BETWEEN 1 AND 500
 OR (e.appeal IS NOT NULL AND (p_reply IS NULL OR length(trim(p_reply)) NOT BETWEEN 1 AND 500)) OR (e.appeal IS NULL AND p_reply IS NOT NULL)
 OR (p_action='score' AND (p_f IS NULL OR p_c IS NULL OR p_o IS NULL OR p_a IS NULL OR p_f NOT BETWEEN 0 AND 400 OR p_c NOT BETWEEN 0 AND 250 OR p_o NOT BETWEEN 0 AND 200 OR p_a NOT BETWEEN 0 AND 150)) THEN RAISE EXCEPTION 'invalid review' USING ERRCODE='22023'; END IF;
 UPDATE bricklab.engineering_entries SET state=CASE WHEN p_action='score' THEN 'scored' ELSE 'rejected' END,
 functionality=CASE WHEN p_action='score' THEN p_f END,complexity=CASE WHEN p_action='score' THEN p_c END,originality=CASE WHEN p_action='score' THEN p_o END,appearance=CASE WHEN p_action='score' THEN p_a END,note=trim(p_note),appeal_reply=p_reply WHERE id=e.id;
 INSERT INTO bricklab.engineering_audit(season_id,entry_id,actor_id,action,detail) VALUES(p_season,e.id,actor,p_action,jsonb_build_object('previousState',e.state,'previousScores',jsonb_build_array(e.functionality,e.complexity,e.originality,e.appearance),'note',p_note,'reply',p_reply));
END $$;
CREATE FUNCTION bricklab.engineering_finalize(p_season text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor(true); s bricklab.engineering_seasons%ROWTYPE;
BEGIN
 SELECT * INTO s FROM bricklab.engineering_seasons WHERE id=p_season FOR UPDATE;
 IF NOT FOUND OR clock_timestamp()<s.results_at THEN RAISE EXCEPTION 'not ready' USING ERRCODE='55000'; END IF;
 IF s.finalized_at IS NOT NULL THEN RETURN; END IF;
 IF EXISTS(SELECT 1 FROM bricklab.engineering_entries WHERE season_id=p_season AND (state='pending' OR (state<>'withdrawn' AND appeal IS NOT NULL AND appeal_reply IS NULL))) THEN RAISE EXCEPTION 'unresolved entries' USING ERRCODE='55000'; END IF;
 -- Explicitly resolve blocked/deleted/private authors before finalization, never silently award them.
 IF EXISTS(SELECT 1 FROM bricklab.engineering_entries e WHERE e.season_id=p_season AND e.state='scored' AND NOT EXISTS(SELECT 1 FROM bricklab.users u JOIN bricklab.public_profiles p ON p.user_id=u.id AND p.visible WHERE u.id=e.owner_id AND u.blocked_at IS NULL)) THEN RAISE EXCEPTION 'eligibility review required' USING ERRCODE='55000'; END IF;
 WITH ranked AS (SELECT id,row_number() OVER(ORDER BY functionality+complexity+originality+appearance DESC,functionality DESC,originality DESC,complexity DESC,appearance DESC,submitted_at,id)::integer AS position FROM bricklab.engineering_entries WHERE season_id=p_season AND state='scored')
 UPDATE bricklab.engineering_entries e SET rank=r.position FROM ranked r WHERE e.id=r.id;
 PERFORM bricklab.engineering_issue_rewards(p_season,actor);
 UPDATE bricklab.engineering_seasons SET finalized_at=clock_timestamp() WHERE id=p_season;
 INSERT INTO bricklab.engineering_audit(season_id,actor_id,action) VALUES(p_season,actor,'finalize');
END $$;
CREATE FUNCTION bricklab.engineering_record_payment(p_season text,p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor(true); s bricklab.engineering_seasons%ROWTYPE;
BEGIN
 SELECT * INTO s FROM bricklab.engineering_seasons WHERE id=p_season FOR UPDATE;
 IF NOT FOUND OR s.finalized_at IS NULL OR s.paid_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM bricklab.engineering_entries WHERE season_id=p_season AND rank=1) THEN RAISE EXCEPTION 'payment record unavailable' USING ERRCODE='55000'; END IF;
 IF p_note IS NULL OR length(trim(p_note)) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'invalid note' USING ERRCODE='22023'; END IF;
 UPDATE bricklab.engineering_seasons SET paid_at=clock_timestamp(),payout_note=trim(p_note) WHERE id=p_season;
 INSERT INTO bricklab.engineering_audit(season_id,actor_id,action) VALUES(p_season,actor,'payment_recorded');
END $$;
REVOKE ALL ON FUNCTION bricklab.engineering_actor(boolean),bricklab.engineering_status(text),bricklab.engineering_submit(text,uuid,integer,text,text,boolean),bricklab.engineering_mine(text),bricklab.engineering_participant_action(text,text,text),bricklab.engineering_gallery(text,integer),bricklab.engineering_admin_list(text,integer),bricklab.engineering_snapshot(text,uuid),bricklab.engineering_review(text,uuid,text,integer,integer,integer,integer,text,text),bricklab.engineering_finalize(text),bricklab.engineering_record_payment(text,text) FROM PUBLIC,bricklab_app;
GRANT EXECUTE ON FUNCTION bricklab.engineering_status(text),bricklab.engineering_submit(text,uuid,integer,text,text,boolean),bricklab.engineering_mine(text),bricklab.engineering_participant_action(text,text,text),bricklab.engineering_gallery(text,integer),bricklab.engineering_admin_list(text,integer),bricklab.engineering_snapshot(text,uuid),bricklab.engineering_review(text,uuid,text,integer,integer,integer,integer,text,text),bricklab.engineering_finalize(text),bricklab.engineering_record_payment(text,text) TO bricklab_app;
