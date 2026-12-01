-- Private director workspace. Bootstrap only when exactly one unblocked admin
-- exists; otherwise a database administrator must explicitly appoint the owner.
CREATE TABLE bricklab.timelapse_studio_owner (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 user_id uuid NOT NULL UNIQUE REFERENCES bricklab.users(id) ON DELETE CASCADE
);
CREATE TABLE bricklab.timelapse_studio_grants (
 user_id uuid PRIMARY KEY REFERENCES bricklab.users(id) ON DELETE CASCADE,
 granted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE bricklab.timelapse_studio_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id uuid NOT NULL,
 target_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('grant','revoke')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO bricklab.timelapse_studio_owner(user_id)
 SELECT (array_agg(a.user_id))[1]
 FROM bricklab.admin_accounts a JOIN bricklab.users u ON u.id=a.user_id
 WHERE u.blocked_at IS NULL HAVING count(*)=1;
REVOKE ALL ON bricklab.timelapse_studio_owner,bricklab.timelapse_studio_grants,bricklab.timelapse_studio_audit FROM PUBLIC,bricklab_app;
CREATE FUNCTION bricklab.timelapse_studio_role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
 SELECT CASE
 WHEN NOT EXISTS(SELECT 1 FROM bricklab.timelapse_studio_owner o JOIN bricklab.admin_accounts a ON a.user_id=o.user_id JOIN bricklab.users u ON u.id=o.user_id WHERE u.blocked_at IS NULL) THEN 'none'
 WHEN NOT EXISTS(SELECT 1 FROM bricklab.users WHERE id=nullif(current_setting('bricklab.user_id',true),'')::uuid AND blocked_at IS NULL) THEN 'none'
 WHEN EXISTS(SELECT 1 FROM bricklab.timelapse_studio_owner o JOIN bricklab.admin_accounts a ON a.user_id=o.user_id WHERE o.user_id=nullif(current_setting('bricklab.user_id',true),'')::uuid) THEN 'owner'
 WHEN EXISTS(SELECT 1 FROM bricklab.timelapse_studio_grants g WHERE g.user_id=nullif(current_setting('bricklab.user_id',true),'')::uuid) THEN 'editor'
 ELSE 'none' END
$$;
CREATE FUNCTION bricklab.timelapse_studio_list() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE result jsonb;
BEGIN
 IF bricklab.timelapse_studio_role()<>'owner' THEN RAISE EXCEPTION 'owner required' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',u.id,'username',u.username,'displayName',u.display_name,'grantedAt',g.granted_at,'blocked',u.blocked_at IS NOT NULL) ORDER BY u.username),'[]'::jsonb) INTO result
 FROM bricklab.timelapse_studio_grants g JOIN bricklab.users u ON u.id=g.user_id;
 RETURN result;
END $$;
CREATE FUNCTION bricklab.timelapse_studio_set(p_username text,p_allowed boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=nullif(current_setting('bricklab.user_id',true),'')::uuid; target uuid; blocked timestamptz;
BEGIN
 IF bricklab.timelapse_studio_role()<>'owner' THEN RAISE EXCEPTION 'owner required' USING ERRCODE='42501'; END IF;
 IF p_username IS NULL OR p_username !~ '^([a-z0-9][a-z0-9_.-]{2,31}|id_[a-f0-9]{32})$' OR p_allowed IS NULL THEN RAISE EXCEPTION 'invalid username' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(907311);
 SELECT id,blocked_at INTO target,blocked FROM bricklab.users WHERE username=p_username;
 IF target IS NULL THEN RAISE EXCEPTION 'account not found' USING ERRCODE='P0002'; END IF;
 IF target=actor OR EXISTS(SELECT 1 FROM bricklab.timelapse_studio_owner WHERE user_id=target) THEN RAISE EXCEPTION 'owner protected' USING ERRCODE='42501'; END IF;
 IF p_allowed THEN
  IF blocked IS NOT NULL THEN RAISE EXCEPTION 'blocked account' USING ERRCODE='42501'; END IF;
  IF (SELECT count(*) FROM bricklab.timelapse_studio_grants)>=200 AND NOT EXISTS(SELECT 1 FROM bricklab.timelapse_studio_grants WHERE user_id=target) THEN RAISE EXCEPTION 'grant limit' USING ERRCODE='54000'; END IF;
  INSERT INTO bricklab.timelapse_studio_grants(user_id) VALUES(target) ON CONFLICT DO NOTHING;
 ELSE
  DELETE FROM bricklab.timelapse_studio_grants WHERE user_id=target;
 END IF;
 IF FOUND THEN INSERT INTO bricklab.timelapse_studio_audit(actor_id,target_id,action) VALUES(actor,target,CASE WHEN p_allowed THEN 'grant' ELSE 'revoke' END); END IF;
END $$;
REVOKE ALL ON FUNCTION bricklab.timelapse_studio_role(),bricklab.timelapse_studio_list(),bricklab.timelapse_studio_set(text,boolean) FROM PUBLIC,bricklab_app;
GRANT EXECUTE ON FUNCTION bricklab.timelapse_studio_role(),bricklab.timelapse_studio_list(),bricklab.timelapse_studio_set(text,boolean) TO bricklab_app;
