-- Season 01 rehearsal storage. No public activation or monetary entitlement.
-- All reads/writes through fixed functions; no direct privileges for the web role.
CREATE TABLE bricklab.season_rehearsal_entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES bricklab.users(id) ON DELETE CASCADE,
 project_id uuid NOT NULL,
 revision integer NOT NULL CHECK (revision>0),
 title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
 document jsonb NOT NULL CHECK (jsonb_typeof(document)='object' AND octet_length(document::text)<=4194304),
 rules_version text NOT NULL CHECK (rules_version='draft-1'),
 submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','scored','rejected','withdrawn')),
 functionality integer CHECK (functionality BETWEEN 0 AND 400),
 complexity integer CHECK (complexity BETWEEN 0 AND 250),
 originality integer CHECK (originality BETWEEN 0 AND 200),
 appearance integer CHECK (appearance BETWEEN 0 AND 150),
 note text NOT NULL DEFAULT '' CHECK (length(note)<=500),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(owner_id,project_id,revision),
 CHECK ((state='scored' AND functionality IS NOT NULL AND complexity IS NOT NULL AND originality IS NOT NULL AND appearance IS NOT NULL)
     OR (state<>'scored' AND functionality IS NULL AND complexity IS NULL AND originality IS NULL AND appearance IS NULL))
);
CREATE TABLE bricklab.season_rehearsal_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 entry_id uuid NOT NULL REFERENCES bricklab.season_rehearsal_entries(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL REFERENCES bricklab.users(id) ON DELETE CASCADE,
 action text NOT NULL CHECK (action IN ('submit','score','reject','withdraw')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 detail jsonb NOT NULL DEFAULT '{}'::jsonb
);
REVOKE ALL ON bricklab.season_rehearsal_entries,bricklab.season_rehearsal_audit FROM PUBLIC,bricklab_app;
-- Isolated rehearsal only: require a real administrator and an unblocked account at the DB boundary.
CREATE FUNCTION bricklab.season_rehearsal_actor() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=nullif(current_setting('bricklab.user_id',true),'')::uuid;
BEGIN
 IF actor IS NULL OR NOT EXISTS(
  SELECT 1 FROM bricklab.admin_accounts a JOIN bricklab.users u ON u.id=a.user_id
  WHERE a.user_id=actor AND u.blocked_at IS NULL
 ) THEN RAISE EXCEPTION 'admin required' USING ERRCODE='42501'; END IF;
 RETURN actor;
END $$;
CREATE FUNCTION bricklab.season_rehearsal_submit(p_project uuid,p_revision integer,p_rules text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.season_rehearsal_actor(); entry uuid; doc jsonb;
BEGIN
 IF p_rules IS DISTINCT FROM 'draft-1' OR p_revision IS NULL OR p_revision<1 THEN
  RAISE EXCEPTION 'invalid rehearsal input' USING ERRCODE='22023';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(actor::text,971301));
 SELECT r.document INTO doc FROM bricklab.projects p JOIN bricklab.project_revisions r ON r.project_id=p.id
 WHERE p.owner_id=actor AND p.id=p_project AND r.revision=p_revision;
 IF doc IS NULL THEN RAISE EXCEPTION 'project not found' USING ERRCODE='P0002'; END IF;
 IF doc->>'format' IS DISTINCT FROM 'bricklab-3d' OR doc->>'version' IS DISTINCT FROM '1'
  OR jsonb_typeof(doc->'parts') IS DISTINCT FROM 'array' OR jsonb_typeof(doc->'connections') IS DISTINCT FROM 'array'
  OR length(trim(coalesce(doc->>'name',''))) NOT BETWEEN 1 AND 120 THEN
  RAISE EXCEPTION 'invalid document' USING ERRCODE='22023';
 END IF;
 IF jsonb_array_length(doc->'parts')=0 OR octet_length(doc::text)>4194304 THEN
  RAISE EXCEPTION 'empty or oversized document' USING ERRCODE='22023';
 END IF;
 SELECT id INTO entry FROM bricklab.season_rehearsal_entries WHERE owner_id=actor AND project_id=p_project AND revision=p_revision;
 IF entry IS NOT NULL THEN RETURN entry; END IF;
 IF (SELECT count(*) FROM bricklab.season_rehearsal_entries WHERE owner_id=actor)>=30 THEN
  RAISE EXCEPTION 'rehearsal limit' USING ERRCODE='54000';
 END IF;
 INSERT INTO bricklab.season_rehearsal_entries(owner_id,project_id,revision,title,document,rules_version)
 VALUES(actor,p_project,p_revision,trim(doc->>'name'),doc,p_rules) RETURNING id INTO entry;
 INSERT INTO bricklab.season_rehearsal_audit(entry_id,actor_id,action) VALUES(entry,actor,'submit');
 RETURN entry;
END $$;
CREATE FUNCTION bricklab.season_rehearsal_list()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.season_rehearsal_actor(); result jsonb;
BEGIN
 SELECT coalesce(jsonb_agg(to_jsonb(row_data) ORDER BY row_data."submittedAt",row_data.id),'[]'::jsonb) INTO result
 FROM (SELECT id,project_id AS "projectId",revision,title,rules_version AS "rulesVersion",submitted_at AS "submittedAt",state,
  CASE WHEN state='scored' THEN jsonb_build_object('functionality',functionality,'complexity',complexity,'originality',originality,'appearance',appearance) END AS scores,
  note,updated_at AS "updatedAt",jsonb_array_length(document->'parts') AS "partCount"
  FROM bricklab.season_rehearsal_entries WHERE owner_id=actor ORDER BY submitted_at,id LIMIT 30) row_data;
 RETURN result;
END $$;
CREATE FUNCTION bricklab.season_rehearsal_snapshot(p_entry uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.season_rehearsal_actor(); result jsonb;
BEGIN
 SELECT document INTO result FROM bricklab.season_rehearsal_entries WHERE id=p_entry AND owner_id=actor;
 IF result IS NULL THEN RAISE EXCEPTION 'entry not found' USING ERRCODE='P0002'; END IF;
 RETURN result;
END $$;
CREATE FUNCTION bricklab.season_rehearsal_review(p_entry uuid,p_action text,p_f integer,p_c integer,p_o integer,p_a integer,p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.season_rehearsal_actor(); old_state text;
BEGIN
 IF p_action IS NULL OR p_action NOT IN ('score','reject','withdraw') OR p_note IS NULL OR length(p_note)>500
  OR (p_action='reject' AND length(trim(p_note))=0) THEN
  RAISE EXCEPTION 'invalid review' USING ERRCODE='22023';
 END IF;
 IF p_action='score' AND (p_f IS NULL OR p_c IS NULL OR p_o IS NULL OR p_a IS NULL OR p_f NOT BETWEEN 0 AND 400 OR p_c NOT BETWEEN 0 AND 250 OR p_o NOT BETWEEN 0 AND 200 OR p_a NOT BETWEEN 0 AND 150) THEN
  RAISE EXCEPTION 'invalid scores' USING ERRCODE='22023';
 END IF;
 SELECT state INTO old_state FROM bricklab.season_rehearsal_entries WHERE id=p_entry AND owner_id=actor FOR UPDATE;
 IF old_state IS NULL THEN RAISE EXCEPTION 'entry not found' USING ERRCODE='P0002'; END IF;
 IF old_state IN ('withdrawn','rejected') THEN RAISE EXCEPTION 'entry closed' USING ERRCODE='55000'; END IF;
 UPDATE bricklab.season_rehearsal_entries SET
  state=CASE p_action WHEN 'score' THEN 'scored' WHEN 'reject' THEN 'rejected' ELSE 'withdrawn' END,
  functionality=CASE WHEN p_action='score' THEN p_f END,
  complexity=CASE WHEN p_action='score' THEN p_c END,
  originality=CASE WHEN p_action='score' THEN p_o END,
  appearance=CASE WHEN p_action='score' THEN p_a END,
  note=p_note,updated_at=clock_timestamp()
 WHERE id=p_entry AND owner_id=actor;
 INSERT INTO bricklab.season_rehearsal_audit(entry_id,actor_id,action,detail) VALUES(p_entry,actor,p_action,
 jsonb_build_object('previousState',old_state,'functionality',p_f,'complexity',p_c,'originality',p_o,'appearance',p_a,'note',p_note));
END $$;
REVOKE ALL ON FUNCTION bricklab.season_rehearsal_actor(),bricklab.season_rehearsal_submit(uuid,integer,text),bricklab.season_rehearsal_list(),bricklab.season_rehearsal_snapshot(uuid),bricklab.season_rehearsal_review(uuid,text,integer,integer,integer,integer,text) FROM PUBLIC,bricklab_app;
GRANT EXECUTE ON FUNCTION bricklab.season_rehearsal_submit(uuid,integer,text),bricklab.season_rehearsal_list(),bricklab.season_rehearsal_snapshot(uuid),bricklab.season_rehearsal_review(uuid,text,integer,integer,integer,integer,text) TO bricklab_app;
