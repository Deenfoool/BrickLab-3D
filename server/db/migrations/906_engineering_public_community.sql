-- Add public competition presentation without exposing private project documents.
ALTER TABLE bricklab.engineering_entries
 ADD COLUMN admitted_at timestamptz,
 ADD COLUMN public_cover bytea CHECK(public_cover IS NULL OR octet_length(public_cover) BETWEEN 12 AND 524288),
 ADD COLUMN telegram_consent boolean NOT NULL DEFAULT false,
 ADD COLUMN presentation_set boolean NOT NULL DEFAULT false;

CREATE FUNCTION bricklab.engineering_submit_public(p_season text,p_project uuid,p_revision integer,p_rules text,p_description text,p_attested boolean,p_telegram boolean,p_cover bytea)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE entry_id uuid;
BEGIN
 IF p_telegram IS NULL OR (p_cover IS NOT NULL AND (octet_length(p_cover) NOT BETWEEN 12 AND 524288 OR substring(p_cover FROM 1 FOR 4)<>convert_to('RIFF','UTF8') OR substring(p_cover FROM 9 FOR 4)<>convert_to('WEBP','UTF8'))) THEN
  RAISE EXCEPTION 'invalid presentation' USING ERRCODE='22023';
 END IF;
 entry_id:=bricklab.engineering_submit(p_season,p_project,p_revision,p_rules,p_description,p_attested);
 -- The first accepted presentation is immutable, including on request retry.
 UPDATE bricklab.engineering_entries SET public_cover=p_cover,telegram_consent=p_telegram,presentation_set=true
 WHERE id=entry_id AND owner_id=bricklab.engineering_actor() AND NOT presentation_set AND admitted_at IS NULL AND state='pending';
 RETURN entry_id;
END $$;
REVOKE ALL ON FUNCTION bricklab.engineering_submit_public(text,uuid,integer,text,text,boolean,boolean,bytea) FROM PUBLIC,bricklab_app;
GRANT EXECUTE ON FUNCTION bricklab.engineering_submit_public(text,uuid,integer,text,text,boolean,boolean,bytea) TO bricklab_app;

CREATE FUNCTION bricklab.engineering_admit(p_season text,p_entry uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor(true); s bricklab.engineering_seasons%ROWTYPE; e bricklab.engineering_entries%ROWTYPE;
BEGIN
 SELECT * INTO s FROM bricklab.engineering_seasons WHERE id=p_season FOR UPDATE;
 IF NOT FOUND OR s.finalized_at IS NOT NULL OR clock_timestamp()<s.starts_at OR clock_timestamp()>=s.appeals_at THEN RAISE EXCEPTION 'admission closed' USING ERRCODE='55000'; END IF;
 SELECT * INTO e FROM bricklab.engineering_entries WHERE id=p_entry AND season_id=p_season FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE='P0002'; END IF;
 IF e.state<>'pending' OR NOT EXISTS(SELECT 1 FROM bricklab.users u JOIN bricklab.public_profiles p ON p.user_id=u.id AND p.visible WHERE u.id=e.owner_id AND u.blocked_at IS NULL AND u.email_verified_at IS NOT NULL) THEN RAISE EXCEPTION 'ineligible' USING ERRCODE='42501'; END IF;
 IF e.admitted_at IS NOT NULL THEN RETURN; END IF;
 UPDATE bricklab.engineering_entries SET admitted_at=clock_timestamp() WHERE id=e.id;
 INSERT INTO bricklab.engineering_audit(season_id,entry_id,actor_id,action) VALUES(p_season,p_entry,actor,'admit');
END $$;
REVOKE ALL ON FUNCTION bricklab.engineering_admit(text,uuid) FROM PUBLIC,bricklab_app;
GRANT EXECUTE ON FUNCTION bricklab.engineering_admit(text,uuid) TO bricklab_app;

CREATE OR REPLACE FUNCTION bricklab.engineering_mine(p_season text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor(); result jsonb;
BEGIN
 SELECT jsonb_build_object('id',e.id,'title',e.title,'revision',e.revision,'state',e.state,'admitted',e.admitted_at IS NOT NULL,'note',e.note,'appeal',e.appeal,'appealReply',e.appeal_reply,'rank',e.rank,
 'scores',CASE WHEN e.state='scored' THEN jsonb_build_object('functionality',e.functionality,'complexity',e.complexity,'originality',e.originality,'appearance',e.appearance) END)
 INTO result FROM bricklab.engineering_entries e WHERE e.season_id=p_season AND e.owner_id=actor;
 RETURN result;
END $$;
CREATE OR REPLACE FUNCTION bricklab.engineering_admin_list(p_season text,p_offset integer DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor(true); result jsonb;
BEGIN
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO result FROM (
 SELECT id,owner_id AS "ownerId",title,description,author_label AS author,revision,state,admitted_at IS NOT NULL AS admitted,public_cover IS NOT NULL AS "coverAvailable",note,appeal,appeal_reply AS "appealReply",rank,submitted_at AS "submittedAt",
 CASE WHEN state='scored' THEN jsonb_build_object('functionality',functionality,'complexity',complexity,'originality',originality,'appearance',appearance) END AS scores
 FROM bricklab.engineering_entries WHERE season_id=p_season ORDER BY submitted_at,id LIMIT 50 OFFSET greatest(0,least(coalesce(p_offset,0),10000))
 ) x;
 RETURN result;
END $$;

-- Only admitted entries or publicly scored entries are visible. Scores remain
-- embargoed until the original appeal opening time, even for an admitted entry.
CREATE OR REPLACE FUNCTION bricklab.engineering_gallery(p_season text,p_offset integer DEFAULT 0) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (
 SELECT e.id,e.title,e.description,e.author_label AS author,e.rank,
 CASE WHEN q.scores_visible THEN e.functionality END AS functionality,
 CASE WHEN q.scores_visible THEN e.complexity END AS complexity,
 CASE WHEN q.scores_visible THEN e.originality END AS originality,
 CASE WHEN q.scores_visible THEN e.appearance END AS appearance,
 CASE WHEN q.scores_visible THEN e.functionality+e.complexity+e.originality+e.appearance END AS total,
 q.scores_visible AND e.state='scored' AS "scoreVisible",
 e.public_cover IS NOT NULL AS "coverAvailable",
 b.public_id AS "buildId",coalesce(cardinality(b.images),0) AS "buildImages",p.public_id AS "profileId"
 FROM bricklab.engineering_entries e JOIN bricklab.engineering_seasons s ON s.id=e.season_id
 JOIN bricklab.public_profiles p ON p.user_id=e.owner_id AND p.visible JOIN bricklab.users u ON u.id=e.owner_id AND u.blocked_at IS NULL
 CROSS JOIN LATERAL (SELECT s.finalized_at IS NOT NULL OR statement_timestamp()>=s.appeals_at AS scores_visible) q
 LEFT JOIN LATERAL (SELECT b.public_id,b.images FROM bricklab.public_builds b WHERE b.project_id=e.project_id AND b.author_id=p.public_id AND b.revision=e.revision AND b.document=e.document LIMIT 1) b ON true
 WHERE e.season_id=p_season AND e.state IN ('pending','scored') AND (e.admitted_at IS NOT NULL OR (e.state='scored' AND q.scores_visible))
 ORDER BY e.rank NULLS LAST,total DESC NULLS LAST,functionality DESC NULLS LAST,originality DESC NULLS LAST,complexity DESC NULLS LAST,appearance DESC NULLS LAST,e.submitted_at,e.id
 LIMIT 50 OFFSET greatest(0,least(coalesce(p_offset,0),10000))
 ) x
$$;
CREATE FUNCTION bricklab.engineering_public_cover(p_season text,p_entry uuid) RETURNS bytea
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
 SELECT e.public_cover FROM bricklab.engineering_entries e
 JOIN bricklab.engineering_seasons s ON s.id=e.season_id JOIN bricklab.public_profiles p ON p.user_id=e.owner_id AND p.visible
 JOIN bricklab.users u ON u.id=e.owner_id AND u.blocked_at IS NULL
 WHERE e.season_id=p_season AND e.id=p_entry AND e.state IN ('pending','scored')
 AND (e.admitted_at IS NOT NULL OR (e.state='scored' AND (s.finalized_at IS NOT NULL OR statement_timestamp()>=s.appeals_at)))
$$;
REVOKE ALL ON FUNCTION bricklab.engineering_public_cover(text,uuid) FROM PUBLIC,bricklab_app;
GRANT EXECUTE ON FUNCTION bricklab.engineering_public_cover(text,uuid) TO bricklab_app;

-- Public posts require a specific opt-in; old clients and historic builds stay private to Telegram.
ALTER TABLE bricklab.public_builds ADD COLUMN telegram_share boolean NOT NULL DEFAULT false;
GRANT INSERT(telegram_share),UPDATE(telegram_share) ON bricklab.public_builds TO bricklab_app;

CREATE FUNCTION bricklab.engineering_admin_cover(p_season text,p_entry uuid) RETURNS bytea
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor(true); result bytea;
BEGIN
 SELECT public_cover INTO result FROM bricklab.engineering_entries WHERE id=p_entry AND season_id=p_season AND state<>'withdrawn';
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION bricklab.engineering_admin_cover(text,uuid) FROM PUBLIC,bricklab_app;
GRANT EXECUTE ON FUNCTION bricklab.engineering_admin_cover(text,uuid) TO bricklab_app;

-- An entirely separate, persistent public delivery ledger. It contains references,
-- not private snapshots or a copy of the administrative outbox. Never purge keys
-- on a timer: doing so would re-enqueue the same season reminders.
CREATE TABLE bricklab.community_telegram_outbox (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 event_key text NOT NULL UNIQUE,
 kind text NOT NULL CHECK(kind IN ('build','entry','start','reminder7','reminder3','reminder1','close','results','winner','release')),
 ref_id uuid,
 revision integer,
 season_id text,
 public_payload jsonb CHECK(public_payload IS NULL OR (jsonb_typeof(public_payload)='object' AND octet_length(public_payload::text)<=4096)),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sending','sent','skipped','uncertain','failed')),
 attempts integer NOT NULL DEFAULT 0,
 next_attempt timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(),
 message_id bigint,
 last_error text
);
ALTER TABLE bricklab.community_telegram_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON bricklab.community_telegram_outbox FROM PUBLIC,bricklab_app;
CREATE INDEX community_telegram_pending ON bricklab.community_telegram_outbox(next_attempt,id) WHERE state='pending';
CREATE FUNCTION bricklab.queue_community_build() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
BEGIN
 IF NOT NEW.telegram_share THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND OLD.telegram_share THEN RETURN NEW; END IF;
 INSERT INTO bricklab.community_telegram_outbox(event_key,kind,ref_id,revision)
 VALUES('build:'||NEW.public_id,'build',NEW.public_id,NEW.revision) ON CONFLICT(event_key) DO NOTHING;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION bricklab.queue_community_build() FROM PUBLIC,bricklab_app;
CREATE TRIGGER community_telegram_new_build AFTER INSERT OR UPDATE OF telegram_share ON bricklab.public_builds FOR EACH ROW EXECUTE FUNCTION bricklab.queue_community_build();

-- Called by the host-only public dispatcher, only with configured public topics.
-- Generate at most the currently applicable reminder; never flood missed reminders.
CREATE FUNCTION bricklab.prepare_community_telegram() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE s bricklab.engineering_seasons%ROWTYPE; k text; e record; moment timestamptz:=clock_timestamp();
BEGIN
 FOR s IN SELECT * FROM bricklab.engineering_seasons WHERE id='season-01' LOOP
  IF s.finalized_at IS NOT NULL THEN k:='results';
  ELSIF moment>=s.closes_at THEN k:='close';
  ELSIF moment>=s.closes_at-interval '1 day' THEN k:='reminder1';
  ELSIF moment>=s.closes_at-interval '3 days' THEN k:='reminder3';
  ELSIF moment>=s.closes_at-interval '7 days' THEN k:='reminder7';
  ELSIF moment>=s.starts_at THEN k:='start';
  ELSE k:=NULL; END IF;
  IF k IS NOT NULL AND moment>=s.starts_at THEN
   INSERT INTO bricklab.community_telegram_outbox(event_key,kind,season_id) VALUES(s.id||':'||k,k,s.id) ON CONFLICT(event_key) DO NOTHING;
  END IF;
  FOR e IN SELECT en.id,en.rank FROM bricklab.engineering_entries en
   WHERE en.season_id=s.id AND en.telegram_consent AND en.state IN ('pending','scored')
   AND (en.admitted_at IS NOT NULL OR (en.state='scored' AND moment>=s.appeals_at)) LOOP
   INSERT INTO bricklab.community_telegram_outbox(event_key,kind,ref_id,season_id)
   VALUES('entry:'||e.id,'entry',e.id,s.id) ON CONFLICT(event_key) DO NOTHING;
   IF s.finalized_at IS NOT NULL AND e.rank BETWEEN 1 AND 3 THEN
    INSERT INTO bricklab.community_telegram_outbox(event_key,kind,ref_id,season_id)
    VALUES('winner:'||e.id,'winner',e.id,s.id) ON CONFLICT(event_key) DO NOTHING;
   END IF;
  END LOOP;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION bricklab.prepare_community_telegram() FROM PUBLIC,bricklab_app;

-- Recheck public visibility and phase at delivery, not only when queued.
CREATE FUNCTION bricklab.community_telegram_payload(p_id bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE o bricklab.community_telegram_outbox%ROWTYPE; s bricklab.engineering_seasons%ROWTYPE; result jsonb; moment timestamptz:=statement_timestamp(); k text;
BEGIN
 SELECT * INTO o FROM bricklab.community_telegram_outbox WHERE id=p_id;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF o.kind='release' THEN RETURN o.public_payload; END IF;
 IF o.kind='build' THEN
  SELECT jsonb_build_object('buildId',b.public_id,'profileId',p.public_id,'author',p.display_name,'title',b.title,'description',b.description,'parts',b.part_count,'images',cardinality(b.images),'category',b.category) INTO result
  FROM bricklab.public_builds b JOIN bricklab.public_profiles p ON p.public_id=b.author_id AND p.visible JOIN bricklab.users u ON u.id=p.user_id AND u.blocked_at IS NULL
  WHERE b.public_id=o.ref_id AND b.revision>=o.revision AND b.telegram_share;
  RETURN result;
 END IF;
 SELECT * INTO s FROM bricklab.engineering_seasons WHERE id=o.season_id;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF o.kind IN ('entry','winner') THEN
  SELECT jsonb_build_object('entryId',e.id,'buildId',b.public_id,'profileId',p.public_id,'author',e.author_label,'title',e.title,'description',e.description,
   'parts',jsonb_array_length(e.document->'parts'),'images',coalesce(cardinality(b.images),0),'cover',e.public_cover IS NOT NULL,
   'rank',CASE WHEN s.finalized_at IS NOT NULL THEN e.rank END,'total',CASE WHEN s.finalized_at IS NOT NULL THEN e.functionality+e.complexity+e.originality+e.appearance END) INTO result
  FROM bricklab.engineering_entries e JOIN bricklab.public_profiles p ON p.user_id=e.owner_id AND p.visible
  JOIN bricklab.users u ON u.id=e.owner_id AND u.blocked_at IS NULL
  LEFT JOIN LATERAL (SELECT b.public_id,b.images FROM bricklab.public_builds b WHERE b.project_id=e.project_id AND b.revision=e.revision AND b.document=e.document AND b.author_id=p.public_id LIMIT 1) b ON true
  WHERE e.id=o.ref_id AND e.season_id=s.id AND e.telegram_consent AND e.state IN ('pending','scored')
  AND (e.admitted_at IS NOT NULL OR (e.state='scored' AND moment>=s.appeals_at))
  AND (o.kind='entry' OR (s.finalized_at IS NOT NULL AND e.rank BETWEEN 1 AND 3));
  RETURN result;
 END IF;
 IF s.finalized_at IS NOT NULL THEN k:='results';
 ELSIF moment>=s.closes_at THEN k:='close';
 ELSIF moment>=s.closes_at-interval '1 day' THEN k:='reminder1';
 ELSIF moment>=s.closes_at-interval '3 days' THEN k:='reminder3';
 ELSIF moment>=s.closes_at-interval '7 days' THEN k:='reminder7';
 ELSIF moment>=s.starts_at THEN k:='start';
 ELSE k:=NULL; END IF;
 IF o.kind IS DISTINCT FROM k THEN RETURN NULL; END IF;
 result:=jsonb_build_object('start',s.starts_at,'close',s.closes_at,'result',s.results_at,'prizeRub',s.prize_rub,'awardPlus',s.award_plus);
 IF o.kind='results' THEN
  result:=result||jsonb_build_object('winners',coalesce((SELECT jsonb_agg(jsonb_build_object('rank',x.rank,'author',x.author_label,'title',x.title,'total',x.total) ORDER BY x.rank)
   FROM (SELECT e.rank,e.author_label,e.title,e.functionality+e.complexity+e.originality+e.appearance AS total
   FROM bricklab.engineering_entries e JOIN bricklab.public_profiles p ON p.user_id=e.owner_id AND p.visible JOIN bricklab.users u ON u.id=e.owner_id AND u.blocked_at IS NULL
   WHERE e.season_id=s.id AND e.state='scored' AND e.rank BETWEEN 1 AND 3 AND e.telegram_consent ORDER BY e.rank) x),'[]'::jsonb));
 END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION bricklab.community_telegram_payload(bigint) FROM PUBLIC,bricklab_app;
