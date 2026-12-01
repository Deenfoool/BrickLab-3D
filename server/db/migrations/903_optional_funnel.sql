-- Optional first-party session metrics. No account IDs, IPs, UA, URL, or document data.
CREATE TABLE bricklab.funnel_sessions (
 token_hash text PRIMARY KEY CHECK(token_hash ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 flags integer NOT NULL CHECK(flags BETWEEN 1 AND 127)
);
CREATE INDEX funnel_created ON bricklab.funnel_sessions(created_at);
REVOKE ALL ON bricklab.funnel_sessions FROM PUBLIC,bricklab_app;
CREATE FUNCTION bricklab.funnel_record(p_hash text,p_event integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
BEGIN
 IF p_hash IS NULL OR p_hash !~ '^[a-f0-9]{64}$' OR p_event IS NULL OR p_event NOT IN (1,2,4,8,16,32,64) THEN RAISE EXCEPTION 'invalid event' USING ERRCODE='22023'; END IF;
 IF p_event=1 THEN
  -- Serializes only new session inserts; bounds storage even under replay/abuse.
  PERFORM pg_advisory_xact_lock(810031,903);
  IF (SELECT count(*) FROM bricklab.funnel_sessions WHERE created_at>=now()-interval '7 days')>=50000 THEN RETURN; END IF;
  INSERT INTO bricklab.funnel_sessions(token_hash,flags) VALUES(p_hash,1) ON CONFLICT DO NOTHING;
 ELSE
  UPDATE bricklab.funnel_sessions SET flags=flags|p_event WHERE token_hash=p_hash AND created_at>=now()-interval '24 hours';
 END IF;
END $$;
CREATE FUNCTION bricklab.funnel_revoke(p_hash text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$ DELETE FROM bricklab.funnel_sessions WHERE token_hash=p_hash $$;
CREATE FUNCTION bricklab.funnel_cleanup() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$ DELETE FROM bricklab.funnel_sessions WHERE created_at<now()-interval '7 days' $$;
REVOKE ALL ON FUNCTION bricklab.funnel_record(text,integer),bricklab.funnel_revoke(text),bricklab.funnel_cleanup() FROM PUBLIC,bricklab_app;
GRANT EXECUTE ON FUNCTION bricklab.funnel_record(text,integer),bricklab.funnel_revoke(text),bricklab.funnel_cleanup() TO bricklab_app;
