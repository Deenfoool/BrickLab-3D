CREATE TABLE bricklab.telegram_invite_v2 (
 user_id uuid PRIMARY KEY REFERENCES bricklab.users(id) ON DELETE CASCADE,
 token text NOT NULL UNIQUE CHECK(token ~ '^[0-9a-f]{32}$'),
 reserved_at timestamptz NOT NULL DEFAULT now(),
 shown_at timestamptz
);
CREATE TABLE bricklab.telegram_invite_events (
 user_id uuid NOT NULL REFERENCES bricklab.telegram_invite_v2(user_id) ON DELETE CASCADE,
 event text NOT NULL CHECK(event IN ('qr_open','close','bot_button','group_button','bot_qr','group_qr','bot_start')),
 day date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
 hits integer NOT NULL DEFAULT 1 CHECK(hits BETWEEN 1 AND 1000),
 PRIMARY KEY(user_id,event,day)
);
CREATE TABLE bricklab.telegram_invite_group_join (
 identity_hash text PRIMARY KEY CHECK(identity_hash ~ '^[0-9a-f]{64}$'),
 source text NOT NULL CHECK(source IN ('group_button','group_qr')),
 joined_day date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date
);
REVOKE ALL ON bricklab.telegram_invite_v2,bricklab.telegram_invite_events,bricklab.telegram_invite_group_join FROM PUBLIC,bricklab_app;
CREATE FUNCTION bricklab.telegram_invite_group_join(p_hash text,p_source text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
BEGIN
 INSERT INTO bricklab.telegram_invite_group_join(identity_hash,source) VALUES(p_hash,p_source)
 ON CONFLICT(identity_hash) DO NOTHING;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION bricklab.telegram_invite_group_join(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bricklab.telegram_invite_group_join(text,text) TO bricklab_app;
CREATE FUNCTION bricklab.telegram_invite_reserve(p_token text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE uid uuid:=nullif(current_setting('bricklab.user_id',true),'')::uuid;
BEGIN
 IF uid IS NULL OR NOT EXISTS(SELECT 1 FROM bricklab.users WHERE id=uid AND blocked_at IS NULL)
 OR EXISTS(SELECT 1 FROM bricklab.telegram_welcome_v1 WHERE user_id=uid) THEN RETURN false; END IF;
 INSERT INTO bricklab.telegram_invite_v2(user_id,token) VALUES(uid,p_token)
 ON CONFLICT(user_id) DO UPDATE SET token=excluded.token,reserved_at=now()
 WHERE telegram_invite_v2.shown_at IS NULL AND telegram_invite_v2.reserved_at<now()-interval '90 seconds';
 RETURN FOUND;
END $$;
CREATE FUNCTION bricklab.telegram_invite_confirm(p_token text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE uid uuid:=nullif(current_setting('bricklab.user_id',true),'')::uuid;
BEGIN
 UPDATE bricklab.telegram_invite_v2 SET shown_at=coalesce(shown_at,now()) WHERE user_id=uid AND token=p_token;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO bricklab.telegram_welcome_v1(user_id) VALUES(uid) ON CONFLICT DO NOTHING;
 RETURN true;
END $$;
CREATE FUNCTION bricklab.telegram_invite_event(p_token text,p_event text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE uid uuid;
BEGIN
 SELECT user_id INTO uid FROM bricklab.telegram_invite_v2
 WHERE token=p_token AND shown_at IS NOT NULL AND reserved_at>now()-interval '30 days';
 IF uid IS NULL THEN RETURN false; END IF;
 IF p_event IN ('qr_open','close') THEN
  IF uid IS DISTINCT FROM nullif(current_setting('bricklab.user_id',true),'')::uuid THEN RETURN false; END IF;
 ELSIF p_event NOT IN ('bot_button','group_button','bot_qr','group_qr','bot_start') THEN RETURN false; END IF;
 INSERT INTO bricklab.telegram_invite_events(user_id,event) VALUES(uid,p_event)
 ON CONFLICT(user_id,event,day) DO UPDATE SET hits=least(1000,telegram_invite_events.hits+1);
 RETURN true;
END $$;
CREATE FUNCTION bricklab.telegram_invite_stats(p_days integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE since_day date; result jsonb;
BEGIN
 IF NOT coalesce(bricklab.is_admin(),false) OR p_days NOT IN (1,7,30,36500) THEN RETURN NULL; END IF;
 since_day:=(now() AT TIME ZONE 'UTC')::date-(p_days-1);
 WITH cohort AS (SELECT user_id,shown_at FROM bricklab.telegram_invite_v2
 WHERE shown_at IS NOT NULL AND (shown_at AT TIME ZONE 'UTC')::date>=since_day),
 events AS (SELECT e.* FROM bricklab.telegram_invite_events e JOIN cohort c USING(user_id)),
 sources AS (SELECT event,count(DISTINCT user_id) AS unique_users,sum(hits) AS hits FROM events GROUP BY event),
 daily AS (SELECT (shown_at AT TIME ZONE 'UTC')::date AS day,count(*) AS shown FROM cohort GROUP BY 1)
 SELECT jsonb_build_object('shown',(SELECT count(*) FROM cohort),
 'converted',(SELECT count(DISTINCT user_id) FROM events WHERE event IN ('bot_button','group_button','bot_qr','group_qr')),
 'qr',(SELECT count(DISTINCT user_id) FROM events WHERE event IN ('bot_qr','group_qr')),
 'linkedAfter',(SELECT count(*) FROM cohort c JOIN bricklab.telegram_links l USING(user_id) WHERE l.linked_at>=c.shown_at),
 'closedWithoutClick',(SELECT count(DISTINCT e.user_id) FROM events e WHERE e.event='close' AND NOT EXISTS(SELECT 1 FROM events a WHERE a.user_id=e.user_id AND a.event IN ('bot_button','group_button','bot_qr','group_qr'))),
 'groupJoins',jsonb_build_object('group_button',(SELECT count(*) FROM bricklab.telegram_invite_group_join WHERE source='group_button' AND joined_day>=since_day),'group_qr',(SELECT count(*) FROM bricklab.telegram_invite_group_join WHERE source='group_qr' AND joined_day>=since_day)),
 'legacy',(SELECT count(*) FROM bricklab.telegram_welcome_v1 w WHERE NOT EXISTS(SELECT 1 FROM bricklab.telegram_invite_v2 v WHERE v.user_id=w.user_id)),
 'sources',coalesce((SELECT jsonb_object_agg(event,jsonb_build_object('unique',unique_users,'hits',hits)) FROM sources),'{}'::jsonb),
 'daily',coalesce((SELECT jsonb_agg(jsonb_build_object('day',day,'shown',shown) ORDER BY day) FROM daily),'[]'::jsonb))
 INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION bricklab.telegram_invite_reserve(text),bricklab.telegram_invite_confirm(text),bricklab.telegram_invite_event(text,text),bricklab.telegram_invite_stats(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bricklab.telegram_invite_reserve(text),bricklab.telegram_invite_confirm(text),bricklab.telegram_invite_event(text,text),bricklab.telegram_invite_stats(integer) TO bricklab_app;
