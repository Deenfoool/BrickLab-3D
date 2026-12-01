-- Referral programme is empty/disabled until explicit operator approval.
CREATE TABLE bricklab.referral_program (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 rules_text text NOT NULL CHECK(length(rules_text) BETWEEN 200 AND 30000),
 rules_version text NOT NULL CHECK(rules_version=encode(sha256(convert_to(rules_text,'UTF8')),'hex')),
 reward_days integer NOT NULL CHECK(reward_days BETWEEN 1 AND 30),
 monthly_cap integer NOT NULL CHECK(monthly_cap BETWEEN 1 AND 10),
 minimum_parts integer NOT NULL CHECK(minimum_parts BETWEEN 1 AND 1000),
 enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE bricklab.referral_codes (
 owner_id uuid PRIMARY KEY REFERENCES bricklab.users(id) ON DELETE CASCADE,
 code text UNIQUE NOT NULL CHECK(code ~ '^[A-F0-9]{16}$'),
 issued_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE bricklab.referral_claims (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 inviter_id uuid NOT NULL REFERENCES bricklab.users(id) ON DELETE CASCADE,
 invited_id uuid UNIQUE NOT NULL REFERENCES bricklab.users(id) ON DELETE CASCADE,
 rules_version text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','rejected','withdrawn')),
 reviewed_at timestamptz,
 reviewed_by uuid REFERENCES bricklab.users(id) ON DELETE SET NULL,
 note text NOT NULL DEFAULT '' CHECK(length(note)<=500),
 reward_days integer CHECK(reward_days BETWEEN 1 AND 30),
 CHECK(inviter_id<>invited_id)
);
CREATE TABLE bricklab.referral_rewards (claim_id uuid PRIMARY KEY,inviter_id uuid NOT NULL REFERENCES bricklab.users(id) ON DELETE CASCADE,days integer NOT NULL CHECK(days BETWEEN 1 AND 30),issued_at timestamptz NOT NULL DEFAULT clock_timestamp());
REVOKE ALL ON bricklab.referral_program,bricklab.referral_codes,bricklab.referral_claims,bricklab.referral_rewards FROM PUBLIC,bricklab_app;
CREATE FUNCTION bricklab.referral_status() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
 SELECT coalesce((SELECT jsonb_build_object('enabled',enabled,'rulesVersion',rules_version,'rulesText',rules_text,'rewardDays',reward_days,'monthlyCap',monthly_cap,'minimumParts',minimum_parts) FROM bricklab.referral_program WHERE singleton AND enabled),jsonb_build_object('enabled',false))
$$;
CREATE FUNCTION bricklab.referral_mine() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor(); result jsonb;
BEGIN
 SELECT jsonb_build_object('code',(SELECT code FROM bricklab.referral_codes WHERE owner_id=actor),
 'claim',(SELECT jsonb_build_object('state',state,'note',note,'createdAt',created_at) FROM bricklab.referral_claims WHERE invited_id=actor),
 'pending',(SELECT count(*) FROM bricklab.referral_claims WHERE inviter_id=actor AND state='pending'),
 'approved',(SELECT count(*) FROM bricklab.referral_claims WHERE inviter_id=actor AND state='approved'),
 'earnedDays',(SELECT coalesce(sum(days),0) FROM bricklab.referral_rewards WHERE inviter_id=actor)) INTO result;
 RETURN result;
END $$;
CREATE FUNCTION bricklab.referral_create_code() RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor(); result text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM bricklab.referral_program WHERE singleton AND enabled) OR NOT EXISTS(SELECT 1 FROM bricklab.users WHERE id=actor AND email_verified_at IS NOT NULL AND blocked_at IS NULL) THEN RAISE EXCEPTION 'ineligible' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(actor::text,904));
 SELECT code INTO result FROM bricklab.referral_codes WHERE owner_id=actor;
 IF result IS NOT NULL THEN RETURN result; END IF;
 INSERT INTO bricklab.referral_codes(owner_id,code) VALUES(actor,upper(substr(replace(gen_random_uuid()::text,'-',''),1,16))) RETURNING code INTO result;
 RETURN result;
END $$;
CREATE FUNCTION bricklab.referral_claim(p_code text,p_rules text,p_attested boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor(); program bricklab.referral_program%ROWTYPE; ref bricklab.referral_codes%ROWTYPE; result uuid;
BEGIN
 SELECT * INTO program FROM bricklab.referral_program WHERE singleton AND enabled FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'programme closed' USING ERRCODE='55000'; END IF;
 IF p_attested IS DISTINCT FROM true OR p_rules IS DISTINCT FROM program.rules_version OR p_code IS NULL OR p_code !~ '^[A-F0-9]{16}$' THEN RAISE EXCEPTION 'invalid claim' USING ERRCODE='22023'; END IF;
 SELECT * INTO ref FROM bricklab.referral_codes WHERE code=p_code;
 IF NOT FOUND OR ref.owner_id=actor OR NOT EXISTS(SELECT 1 FROM bricklab.users WHERE id=ref.owner_id AND email_verified_at IS NOT NULL AND blocked_at IS NULL)
 OR NOT EXISTS(SELECT 1 FROM bricklab.users WHERE id=actor AND email_verified_at IS NOT NULL AND blocked_at IS NULL AND created_at>=ref.issued_at AND created_at>=now()-interval '14 days')
 OR EXISTS(SELECT 1 FROM bricklab.admin_accounts WHERE user_id IN (actor,ref.owner_id)) THEN RAISE EXCEPTION 'ineligible' USING ERRCODE='42501'; END IF;
 INSERT INTO bricklab.referral_claims(inviter_id,invited_id,rules_version) VALUES(ref.owner_id,actor,p_rules) RETURNING id INTO result;
 RETURN result;
END $$;
CREATE FUNCTION bricklab.referral_qualifies(p_user uuid,p_parts integer) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
 SELECT EXISTS(SELECT 1 FROM bricklab.users u JOIN bricklab.projects p ON p.owner_id=u.id JOIN bricklab.project_revisions r ON r.project_id=p.id AND r.revision=p.head_revision
 WHERE u.id=p_user AND u.email_verified_at IS NOT NULL AND u.blocked_at IS NULL AND r.created_at>=u.created_at
 AND CASE WHEN jsonb_typeof(r.document->'parts')='array' THEN jsonb_array_length(r.document->'parts')>=p_parts ELSE false END
 AND NOT (r.document ? 'communityOrigin'))
$$;
CREATE FUNCTION bricklab.referral_admin_list(p_offset integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor(true); result jsonb;
BEGIN
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO result FROM (
 SELECT c.id,c.inviter_id AS "inviterId",c.invited_id AS "invitedId",i.display_name AS inviter,u.display_name AS invited,c.state,c.note,c.reward_days AS "rewardDays",c.created_at AS "createdAt",
 bricklab.referral_qualifies(c.invited_id,coalesce((SELECT minimum_parts FROM bricklab.referral_program WHERE singleton),1000)) AS qualifies
 FROM bricklab.referral_claims c JOIN bricklab.users i ON i.id=c.inviter_id JOIN bricklab.users u ON u.id=c.invited_id
 ORDER BY (c.state='pending') DESC,c.created_at,c.id LIMIT 50 OFFSET greatest(0,least(coalesce(p_offset,0),10000))
 ) x;
 RETURN result;
END $$;
CREATE FUNCTION bricklab.referral_review(p_id uuid,p_approve boolean,p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor(true); program bricklab.referral_program%ROWTYPE; claim bricklab.referral_claims%ROWTYPE; starts timestamptz; promo_code text;
BEGIN
 IF p_approve IS NULL OR p_note IS NULL OR length(trim(p_note)) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'invalid review' USING ERRCODE='22023'; END IF;
 SELECT * INTO program FROM bricklab.referral_program WHERE singleton AND enabled FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'programme closed' USING ERRCODE='55000'; END IF;
 SELECT * INTO claim FROM bricklab.referral_claims WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE='P0002'; END IF;
 IF claim.state<>'pending' THEN RAISE EXCEPTION 'already reviewed' USING ERRCODE='55000'; END IF;
 IF p_approve THEN
  IF claim.rules_version IS DISTINCT FROM program.rules_version OR NOT bricklab.referral_qualifies(claim.invited_id,program.minimum_parts)
  OR NOT EXISTS(SELECT 1 FROM bricklab.users WHERE id=claim.inviter_id AND blocked_at IS NULL AND email_verified_at IS NOT NULL)
  OR EXISTS(SELECT 1 FROM bricklab.admin_accounts WHERE user_id IN (claim.inviter_id,claim.invited_id))
  OR (SELECT count(*) FROM bricklab.referral_rewards WHERE inviter_id=claim.inviter_id AND issued_at>=(date_trunc('month',now() AT TIME ZONE 'Europe/Moscow') AT TIME ZONE 'Europe/Moscow'))>=program.monthly_cap
  THEN RAISE EXCEPTION 'claim not eligible or monthly limit' USING ERRCODE='55000'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(claim.inviter_id::text,312042));
  SELECT greatest(now(),coalesce((SELECT max(g.expires_at) FROM bricklab.commerce_grants g JOIN bricklab.commerce_orders o ON o.id=g.order_id AND o.user_id=g.user_id WHERE g.user_id=claim.inviter_id AND g.kind='subscription' AND g.revoked_at IS NULL AND o.environment='live' AND o.status='succeeded'),now()),coalesce((SELECT max(expires_at) FROM bricklab.hub_promo_grants WHERE user_id=claim.inviter_id),now())) INTO starts;
  promo_code:='RF-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,26));
  INSERT INTO bricklab.hub_promos(code,days,max_uses,expires_at,created_by,disabled) VALUES(promo_code,program.reward_days,1,now(),actor,true);
  INSERT INTO bricklab.hub_promo_grants(code,user_id,granted_at,expires_at) VALUES(promo_code,claim.inviter_id,starts,starts+make_interval(days=>program.reward_days));
  INSERT INTO bricklab.referral_rewards(claim_id,inviter_id,days) VALUES(claim.id,claim.inviter_id,program.reward_days);
 END IF;
 UPDATE bricklab.referral_claims SET state=CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,reviewed_at=clock_timestamp(),reviewed_by=actor,note=trim(p_note),reward_days=CASE WHEN p_approve THEN program.reward_days END WHERE id=p_id;
END $$;
CREATE FUNCTION bricklab.referral_withdraw() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE actor uuid:=bricklab.engineering_actor();
BEGIN
 UPDATE bricklab.referral_claims SET state='withdrawn' WHERE invited_id=actor AND state='pending';
 IF NOT FOUND THEN RAISE EXCEPTION 'no pending claim' USING ERRCODE='55000'; END IF;
END $$;
REVOKE ALL ON FUNCTION bricklab.referral_status(),bricklab.referral_mine(),bricklab.referral_create_code(),bricklab.referral_claim(text,text,boolean),bricklab.referral_qualifies(uuid,integer),bricklab.referral_admin_list(integer),bricklab.referral_review(uuid,boolean,text),bricklab.referral_withdraw() FROM PUBLIC,bricklab_app;
GRANT EXECUTE ON FUNCTION bricklab.referral_status(),bricklab.referral_mine(),bricklab.referral_create_code(),bricklab.referral_claim(text,text,boolean),bricklab.referral_admin_list(integer),bricklab.referral_review(uuid,boolean,text),bricklab.referral_withdraw() TO bricklab_app;
