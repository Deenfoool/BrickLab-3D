-- CRM exposes account metadata only; no private project content or payment secrets.
CREATE TABLE bricklab.control_last_seen (
 user_id uuid PRIMARY KEY REFERENCES bricklab.users(id) ON DELETE CASCADE,
 seen_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON bricklab.control_last_seen FROM PUBLIC,bricklab_app;
CREATE FUNCTION bricklab.control_seen() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE uid uuid:=nullif(current_setting('bricklab.user_id',true),'')::uuid;
BEGIN
 IF uid IS NULL OR NOT EXISTS(SELECT 1 FROM bricklab.users WHERE id=uid AND blocked_at IS NULL) THEN RETURN; END IF;
 INSERT INTO bricklab.control_last_seen(user_id) VALUES(uid)
 ON CONFLICT(user_id) DO UPDATE SET seen_at=now()
 WHERE control_last_seen.seen_at<now()-interval '60 seconds';
END $$;
CREATE FUNCTION bricklab.control_crm_list(p jsonb,p_online jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE q text:=lower(btrim(coalesce(p->>'q',''))); st text:=coalesce(p->>'status','all');
 plan text:=coalesce(p->>'plan','all'); pres text:=coalesce(p->>'presence','all');
 verification text:=coalesce(p->>'verification','all'); tg text:=coalesce(p->>'telegram','all');
 ordering text:=coalesce(p->>'sort','newest'); skip integer:=coalesce((p->>'offset')::integer,0);
 take integer:=coalesce((p->>'limit')::integer,30); result jsonb;
BEGIN
 IF NOT bricklab.is_admin() THEN RETURN NULL; END IF;
 IF length(q)>100 OR st NOT IN ('all','active','blocked','deletion','admin')
 OR plan NOT IN ('all','plus','free') OR pres NOT IN ('all','online','offline')
 OR verification NOT IN ('all','verified','unverified') OR tg NOT IN ('all','linked','unlinked')
 OR ordering NOT IN ('newest','oldest','name','activity','projects') OR skip NOT BETWEEN 0 AND 100000
 OR take NOT IN (20,30,50) OR jsonb_typeof(p_online) IS DISTINCT FROM 'array' OR jsonb_array_length(p_online)>20000 THEN RETURN NULL; END IF;
 WITH live AS MATERIALIZED (SELECT value::uuid AS id FROM jsonb_array_elements_text(p_online)),
 base AS MATERIALIZED (
  SELECT u.id,u.email,u.username,u.display_name AS "displayName",u.created_at AS "createdAt",
   u.email_verified_at AS "verifiedAt",u.blocked_at AS "blockedAt",pp.public_id AS "publicId",
   a.user_id IS NOT NULL AS admin, d.review_after AS "deletionAfter",b.until_at AS "temporaryUntil",
   s.seen_at AS "lastSeen", (u.blocked_at IS NULL AND EXISTS(SELECT 1 FROM live WHERE id=u.id)) AS online,
   bricklab.hub_plus_end(u.id) AS "plusUntil",
   EXISTS(SELECT 1 FROM bricklab.telegram_links l WHERE l.user_id=u.id) AS telegram,
   (SELECT count(*)::integer FROM bricklab.projects pr WHERE pr.owner_id=u.id) AS projects,
   (SELECT count(*)::integer FROM bricklab.support_cases sc WHERE sc.user_id=u.id AND sc.status<>'resolved') AS "openCases"
  FROM bricklab.users u LEFT JOIN bricklab.public_profiles pp ON pp.user_id=u.id
  LEFT JOIN bricklab.admin_accounts a ON a.user_id=u.id
  LEFT JOIN bricklab.control_deletion_requests d ON d.user_id=u.id
  LEFT JOIN bricklab.control_temporary_blocks b ON b.user_id=u.id
  LEFT JOIN bricklab.control_last_seen s ON s.user_id=u.id
  WHERE q='' OR strpos(lower(concat_ws(' ',u.email,u.display_name,u.username,u.id::text)),q)>0
 ), filtered AS MATERIALIZED (
  SELECT * FROM base x WHERE
   (st='all' OR st='active' AND x."blockedAt" IS NULL OR st='blocked' AND x."blockedAt" IS NOT NULL OR st='deletion' AND x."deletionAfter" IS NOT NULL OR st='admin' AND x.admin)
   AND (plan='all' OR plan='plus' AND x."plusUntil" IS NOT NULL OR plan='free' AND x."plusUntil" IS NULL)
   AND (pres='all' OR pres='online' AND x.online OR pres='offline' AND NOT x.online)
   AND (verification='all' OR verification='verified' AND x."verifiedAt" IS NOT NULL OR verification='unverified' AND x."verifiedAt" IS NULL)
   AND (tg='all' OR tg='linked' AND x.telegram OR tg='unlinked' AND NOT x.telegram)
 ), ranked AS (
  SELECT x.*,row_number() OVER (ORDER BY
    CASE WHEN ordering='newest' THEN x."createdAt" END DESC,
    CASE WHEN ordering='oldest' THEN x."createdAt" END ASC,
    CASE WHEN ordering='name' THEN lower(x."displayName") END ASC,
    CASE WHEN ordering='activity' THEN x.online END DESC NULLS LAST,
    CASE WHEN ordering='activity' THEN x."lastSeen" END DESC NULLS LAST,
    CASE WHEN ordering='projects' THEN x.projects END DESC NULLS LAST,
    x.id) AS rn FROM filtered x
 ), page AS (SELECT * FROM ranked ORDER BY rn LIMIT take OFFSET skip)
 SELECT jsonb_build_object('total',(SELECT count(*) FROM filtered),
  'items',coalesce((SELECT jsonb_agg(to_jsonb(page)-'rn' ORDER BY rn) FROM page),'[]'::jsonb),
  'nextOffset',CASE WHEN (SELECT count(*) FROM filtered)>skip+take AND skip+take<=100000 THEN skip+take END) INTO result;
 RETURN result;
END $$;
CREATE FUNCTION bricklab.control_crm_detail(p_target uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE base jsonb;
BEGIN
 IF NOT bricklab.is_admin() THEN RETURN NULL; END IF;
 base:=bricklab.control_user('detail',p_target,'{}'::jsonb);
 IF base IS NULL THEN RETURN NULL; END IF;
 RETURN base||jsonb_build_object(
  'verifiedAt',(SELECT email_verified_at FROM bricklab.users WHERE id=p_target),
  'lastSeen',(SELECT seen_at FROM bricklab.control_last_seen WHERE user_id=p_target),
  'plusUntil',bricklab.hub_plus_end(p_target),
  'orders',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."createdAt" DESC),'[]'::jsonb) FROM (
   SELECT order_number AS "orderNumber",title,status,environment,amount_kopecks AS "amountKopecks",refunded_kopecks AS "refundedKopecks",created_at AS "createdAt" FROM bricklab.commerce_orders WHERE user_id=p_target ORDER BY created_at DESC,id LIMIT 50)x),
  'awards',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."awardedAt" DESC),'[]'::jsonb) FROM (
   SELECT award,awarded_at AS "awardedAt" FROM bricklab.workshop_awards WHERE user_id=p_target ORDER BY awarded_at DESC,award LIMIT 200)x),
  'cases',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."updatedAt" DESC),'[]'::jsonb) FROM (
   SELECT id,number::text,category,status,updated_at AS "updatedAt" FROM bricklab.support_cases WHERE user_id=p_target ORDER BY updated_at DESC,id LIMIT 50)x),
  'history',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."createdAt" DESC),'[]'::jsonb) FROM (
   SELECT action,detail,created_at AS "createdAt",actor_id AS "actorId" FROM bricklab.control_log WHERE target_id=p_target
   UNION ALL SELECT action,reason,created_at,actor_id FROM bricklab.admin_audit WHERE target_id=p_target
   ORDER BY "createdAt" DESC LIMIT 100)x)
 );
END $$;
REVOKE ALL ON FUNCTION bricklab.control_seen(),bricklab.control_crm_list(jsonb,jsonb),bricklab.control_crm_detail(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bricklab.control_seen(),bricklab.control_crm_list(jsonb,jsonb),bricklab.control_crm_detail(uuid) TO bricklab_app;
