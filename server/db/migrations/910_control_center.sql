-- Private support conversations and reversible deletion requests. No direct runtime table access.
CREATE TABLE bricklab.support_cases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 user_id uuid REFERENCES bricklab.users(id) ON DELETE CASCADE,
 guest_hash text CHECK(guest_hash ~ '^[0-9a-f]{64}$'),
 category text NOT NULL CHECK(category IN ('editor','account','payment','other','admin')),
 status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','working','resolved')),
 priority boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 first_reply_at timestamptz,
 resolved_at timestamptz,
 rating integer CHECK(rating BETWEEN 1 AND 5),
 visitor_read_at timestamptz,
 CHECK((user_id IS NULL) <> (guest_hash IS NULL))
);
CREATE INDEX support_case_user ON bricklab.support_cases(user_id,updated_at DESC);
CREATE INDEX support_case_guest ON bricklab.support_cases(guest_hash,updated_at DESC);
CREATE TABLE bricklab.support_messages (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 case_id uuid NOT NULL REFERENCES bricklab.support_cases(id) ON DELETE CASCADE,
 sender text NOT NULL CHECK(sender IN ('visitor','operator','bot')),
 body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 2000),
 client_key text CHECK(client_key ~ '^[0-9]{1,18}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX support_messages_case ON bricklab.support_messages(case_id,id);
CREATE UNIQUE INDEX support_message_idempotency ON bricklab.support_messages(case_id,client_key) WHERE client_key IS NOT NULL;
CREATE TABLE bricklab.support_attachments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 case_id uuid NOT NULL REFERENCES bricklab.support_cases(id) ON DELETE CASCADE,
 message_id bigint UNIQUE NOT NULL REFERENCES bricklab.support_messages(id) ON DELETE CASCADE,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
 mime text NOT NULL CHECK(mime IN ('image/png','image/jpeg','image/webp','application/json')),
 data bytea NOT NULL CHECK(octet_length(data) BETWEEN 1 AND 2097152),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_attachment_case ON bricklab.support_attachments(case_id);
CREATE INDEX support_attachment_created ON bricklab.support_attachments(created_at);
CREATE TABLE bricklab.support_articles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 question text NOT NULL CHECK(length(btrim(question)) BETWEEN 1 AND 160),
 answer text NOT NULL CHECK(length(btrim(answer)) BETWEEN 1 AND 2000),
 keywords text NOT NULL CHECK(length(keywords)<=250),
 language text NOT NULL CHECK(language IN ('ru','en')),
 enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE bricklab.support_operator (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 accepting boolean NOT NULL DEFAULT false,
 heartbeat timestamptz
);
INSERT INTO bricklab.support_operator(singleton) VALUES(true);
CREATE TABLE bricklab.control_notes (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES bricklab.users(id) ON DELETE CASCADE,
 actor_id uuid REFERENCES bricklab.users(id) ON DELETE SET NULL,
 body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 1000),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE bricklab.control_deletion_requests (
 user_id uuid PRIMARY KEY REFERENCES bricklab.users(id) ON DELETE CASCADE,
 actor_id uuid REFERENCES bricklab.users(id) ON DELETE SET NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 previous_blocked_at timestamptz,
 requested_at timestamptz NOT NULL DEFAULT now(),
 review_after timestamptz NOT NULL DEFAULT now()+interval '14 days'
);
CREATE TABLE bricklab.control_temporary_blocks (
 user_id uuid PRIMARY KEY REFERENCES bricklab.users(id) ON DELETE CASCADE,
 until_at timestamptz NOT NULL
);
CREATE TABLE bricklab.control_log (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id uuid REFERENCES bricklab.users(id) ON DELETE SET NULL,
 target_id uuid NOT NULL,
 action text NOT NULL,
 detail text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE bricklab.control_announcements (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id uuid REFERENCES bricklab.users(id) ON DELETE SET NULL,
 body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 2000),
 audience text NOT NULL CHECK(audience IN ('all','verified')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE bricklab.control_announcement_reads (
 user_id uuid REFERENCES bricklab.users(id) ON DELETE CASCADE,
 announcement_id bigint REFERENCES bricklab.control_announcements(id) ON DELETE CASCADE,
 PRIMARY KEY(user_id,announcement_id)
);
REVOKE ALL ON bricklab.support_cases,bricklab.support_messages,bricklab.support_attachments,bricklab.support_articles,bricklab.support_operator,bricklab.control_notes,bricklab.control_deletion_requests,bricklab.control_temporary_blocks,bricklab.control_log,bricklab.control_announcements,bricklab.control_announcement_reads FROM PUBLIC,bricklab_app;
INSERT INTO bricklab.support_articles(question,answer,keywords,language) VALUES
 ('Как сохранить сборку?','Сохрани проект в редакторе. Для облачного хранения войди в свою мастерскую. Локальную копию можно экспортировать через меню проекта.','сохранить,сохранение,экспорт','ru'),
 ('Как привязать Telegram?','Открой настройки своей мастерской, раздел интеграций Telegram. Следуй инструкции привязки аккаунта.','привязать telegram,привязка телеграм','ru'),
 ('How do I save a build?','Save the project in the editor. Sign in for cloud storage or export a local copy from the project menu.','save build,export project','en'),
 ('How do I link Telegram?','Open your workshop settings and follow the Telegram integration instructions.','link telegram,connect telegram','en');

CREATE FUNCTION bricklab.support_control(p_action text,p_guest text,p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE uid uuid:=nullif(current_setting('bricklab.user_id',true),'')::uuid;
 adm boolean:=bricklab.is_admin(); cid uuid; c bricklab.support_cases; txt text; cat text;
 ans text; target uuid; lang text; n integer; result jsonb;
BEGIN
 IF uid IS NOT NULL AND NOT EXISTS(SELECT 1 FROM bricklab.users WHERE id=uid AND blocked_at IS NULL) THEN RETURN NULL; END IF;
 IF uid IS NULL AND (p_guest IS NULL OR p_guest !~ '^[0-9a-f]{64}$') THEN RETURN NULL; END IF;
 IF p_action LIKE 'admin_%' AND NOT adm THEN RETURN NULL; END IF;
 IF p_action='list' OR p_action='admin_list' THEN
  SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO result FROM (
   SELECT s.id,s.number::text,s.category,s.status,s.priority,s.updated_at AS "updatedAt",s.rating,
   CASE WHEN adm AND p_action='admin_list' THEN coalesce(u.display_name,'Guest') END AS name,
   CASE WHEN adm AND p_action='admin_list' THEN s.user_id END AS "userId",
   (SELECT left(m.body,160) FROM bricklab.support_messages m WHERE m.case_id=s.id ORDER BY m.id DESC LIMIT 1) AS preview,
   CASE WHEN p_action='admin_list' THEN (SELECT m.id::text FROM bricklab.support_messages m WHERE m.case_id=s.id AND m.sender='visitor' ORDER BY m.id DESC LIMIT 1) END AS "visitorMessageId",
   EXISTS(SELECT 1 FROM bricklab.support_messages m WHERE m.case_id=s.id AND m.sender<>'visitor' AND m.created_at>coalesce(s.visitor_read_at,'-infinity')) AS unread
   FROM bricklab.support_cases s LEFT JOIN bricklab.users u ON u.id=s.user_id
   WHERE (p_action='admin_list' AND adm) OR (p_action='list' AND ((uid IS NOT NULL AND s.user_id=uid) OR (uid IS NULL AND s.guest_hash=p_guest)))
   ORDER BY CASE WHEN p_action='admin_list' THEN s.status='resolved' ELSE false END,s.updated_at DESC LIMIT 100
  ) x;
  RETURN jsonb_build_object('items',result,'operatorOnline',(SELECT accepting AND heartbeat>now()-interval '90 seconds' FROM bricklab.support_operator WHERE singleton));
 END IF;
 IF p_action='admin_status' THEN
  UPDATE bricklab.support_operator SET accepting=(p_data->>'accepting')::boolean,heartbeat=now() WHERE singleton;
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF p_action='admin_articles' THEN
  RETURN jsonb_build_object('items',(SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY question),'[]'::jsonb) FROM bricklab.support_articles a));
 END IF;
 IF p_action='admin_article' THEN
  IF p_data->>'id' IS NULL THEN
   IF (SELECT count(*) FROM bricklab.support_articles)>=200 THEN RETURN NULL; END IF;
   INSERT INTO bricklab.support_articles(question,answer,keywords,language,enabled) VALUES(p_data->>'question',p_data->>'answer',coalesce(p_data->>'keywords',''),p_data->>'language',coalesce((p_data->>'enabled')::boolean,true));
  ELSE
   UPDATE bricklab.support_articles SET question=p_data->>'question',answer=p_data->>'answer',keywords=coalesce(p_data->>'keywords',''),language=p_data->>'language',enabled=coalesce((p_data->>'enabled')::boolean,true) WHERE id=(p_data->>'id')::uuid;
   IF NOT FOUND THEN RETURN NULL; END IF;
  END IF;
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF p_action='admin_stats' THEN
  RETURN jsonb_build_object('new',(SELECT count(*) FROM bricklab.support_cases WHERE status='new'),'working',(SELECT count(*) FROM bricklab.support_cases WHERE status='working'),'resolved',(SELECT count(*) FROM bricklab.support_cases WHERE status='resolved'),'rating',(SELECT round(avg(rating),2) FROM bricklab.support_cases),'replyMinutes',(SELECT round(avg(extract(epoch FROM first_reply_at-created_at)/60),1) FROM bricklab.support_cases WHERE first_reply_at IS NOT NULL));
 END IF;
 IF p_action='create' OR p_action='admin_message' THEN
  txt:=btrim(p_data->>'body');cat:=p_data->>'category';lang:=coalesce(p_data->>'language','ru');
  IF txt IS NULL OR length(txt) NOT BETWEEN 1 AND 2000 THEN RETURN NULL; END IF;
  IF p_action='admin_message' THEN
   target:=(p_data->>'userId')::uuid;cat:='admin';
   IF NOT EXISTS(SELECT 1 FROM bricklab.users WHERE id=target) THEN RETURN NULL; END IF;
   INSERT INTO bricklab.support_cases(user_id,category,status,first_reply_at) VALUES(target,cat,'working',now()) RETURNING id INTO cid;
   INSERT INTO bricklab.support_messages(case_id,sender,body) VALUES(cid,'operator',txt);
   INSERT INTO bricklab.control_log(actor_id,target_id,action,detail) VALUES(uid,target,'message','Support conversation created');
  ELSE
   IF cat IS NULL OR cat NOT IN ('editor','account','payment','other') THEN RETURN NULL; END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended(coalesce(uid::text,p_guest),910));
   IF (SELECT count(*) FROM bricklab.support_cases s WHERE ((uid IS NOT NULL AND s.user_id=uid) OR (uid IS NULL AND s.guest_hash=p_guest)) AND s.created_at>now()-interval '1 day')>=5 THEN RETURN NULL; END IF;
   IF uid IS NULL THEN
    PERFORM pg_advisory_xact_lock(810031,910);
    IF (SELECT count(*) FROM bricklab.support_cases WHERE user_id IS NULL AND created_at>now()-interval '1 day')>=200 OR (SELECT count(*) FROM bricklab.support_cases WHERE user_id IS NULL)>=2000 THEN RETURN NULL; END IF;
   END IF;
   INSERT INTO bricklab.support_cases(user_id,guest_hash,category,priority) VALUES(uid,CASE WHEN uid IS NULL THEN p_guest END,cat,cat='payment') RETURNING id INTO cid;
   INSERT INTO bricklab.support_messages(case_id,sender,body) VALUES(cid,'visitor',txt);
   SELECT a.answer INTO ans FROM bricklab.support_articles a WHERE a.enabled AND a.language=lang AND EXISTS(SELECT 1 FROM unnest(string_to_array(a.keywords,',')) k WHERE length(btrim(k))>=4 AND strpos(lower(txt),lower(btrim(k)))>0) ORDER BY a.id LIMIT 1;
   IF NOT EXISTS(SELECT 1 FROM bricklab.support_operator WHERE accepting AND heartbeat>now()-interval '90 seconds') THEN
    IF ans IS NOT NULL THEN
     INSERT INTO bricklab.support_messages(case_id,sender,body) VALUES(cid,'bot',ans);
    ELSE
     INSERT INTO bricklab.support_messages(case_id,sender,body) VALUES(cid,'bot',CASE WHEN lang='en' THEN 'Your question has been received. An operator will review it when available.' ELSE 'Обращение принято. Оператор ответит, когда будет доступен.' END);
    END IF;
   END IF;
  END IF;
  RETURN jsonb_build_object('id',cid);
 END IF;
 IF p_action NOT IN ('thread','admin_thread','send','admin_reply','admin_resolve','admin_reopen','visitor_resolve','visitor_reopen','rating','attach','download','admin_download') THEN RETURN NULL; END IF;
 cid:=(p_data->>'id')::uuid;
 SELECT * INTO c FROM bricklab.support_cases s WHERE s.id=cid AND ((adm AND p_action LIKE 'admin_%') OR (uid IS NOT NULL AND s.user_id=uid) OR (uid IS NULL AND s.guest_hash=p_guest)) FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_action IN ('thread','admin_thread') THEN
  IF p_action='thread' THEN UPDATE bricklab.support_cases SET visitor_read_at=clock_timestamp() WHERE id=cid; END IF;
  RETURN jsonb_build_object('id',cid,'number',c.number::text,'status',c.status,'rating',c.rating,'messages',(SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.id),'[]'::jsonb) FROM (SELECT sm.id,sm.sender,sm.body,sm.created_at AS "createdAt",(SELECT jsonb_build_object('id',a.id,'name',a.name,'size',octet_length(a.data)) FROM bricklab.support_attachments a WHERE a.message_id=sm.id) AS attachment FROM bricklab.support_messages sm WHERE sm.case_id=cid ORDER BY sm.id DESC LIMIT 200) m));
 END IF;
 IF p_action IN ('download','admin_download') THEN
  RETURN (SELECT jsonb_build_object('name',a.name,'mime',a.mime,'data',encode(a.data,'base64')) FROM bricklab.support_attachments a WHERE a.case_id=cid AND a.id=(p_data->>'attachmentId')::uuid);
 END IF;
 IF p_action='attach' THEN
  IF c.status='resolved' OR (SELECT count(*) FROM bricklab.support_messages WHERE case_id=cid)>=1000 THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(810031,911);
  IF (SELECT count(*) FROM bricklab.support_attachments WHERE case_id=cid)>=3 OR (SELECT coalesce(sum(octet_length(data)),0) FROM bricklab.support_attachments WHERE created_at>now()-interval '1 day')>=67108864 OR (SELECT coalesce(sum(octet_length(data)),0) FROM bricklab.support_attachments)>=268435456 THEN RETURN NULL; END IF;
  WITH inserted AS (INSERT INTO bricklab.support_messages(case_id,sender,body) VALUES(cid,'visitor',CASE WHEN p_data->>'language'='en' THEN 'Attachment' ELSE 'Вложение' END) RETURNING id)
  INSERT INTO bricklab.support_attachments(case_id,message_id,name,mime,data)
  SELECT cid,id,p_data->>'name',p_data->>'mime',decode(p_data->>'data','base64') FROM inserted;
  UPDATE bricklab.support_cases SET updated_at=now() WHERE id=cid;
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF p_action='rating' THEN
  n:=(p_data->>'rating')::integer;
  IF c.status<>'resolved' OR c.rating IS NOT NULL OR n IS NULL OR n NOT BETWEEN 1 AND 5 THEN RETURN NULL; END IF;
  UPDATE bricklab.support_cases SET rating=n WHERE id=cid;
 ELSIF p_action IN ('admin_resolve','admin_reopen','visitor_resolve','visitor_reopen') THEN
  UPDATE bricklab.support_cases SET status=CASE WHEN p_action IN ('admin_resolve','visitor_resolve') THEN 'resolved' WHEN p_action='visitor_reopen' THEN 'new' ELSE 'working' END,updated_at=now(),resolved_at=CASE WHEN p_action IN ('admin_resolve','visitor_resolve') THEN now() END,rating=CASE WHEN p_action IN ('admin_reopen','visitor_reopen') THEN NULL ELSE rating END WHERE id=cid;
 ELSE
  txt:=btrim(p_data->>'body');
  IF txt IS NULL OR length(txt) NOT BETWEEN 1 AND 2000 OR c.status='resolved' THEN RETURN NULL; END IF;
  IF (SELECT count(*) FROM bricklab.support_messages WHERE case_id=cid AND created_at>now()-interval '1 minute')>=12 OR (SELECT count(*) FROM bricklab.support_messages WHERE case_id=cid)>=1000 THEN RETURN NULL; END IF;
  INSERT INTO bricklab.support_messages(case_id,sender,body,client_key) VALUES(cid,CASE WHEN p_action='admin_reply' THEN 'operator' ELSE 'visitor' END,txt,CASE WHEN p_action='admin_reply' THEN p_data->>'requestId' END)
  ON CONFLICT(case_id,client_key) WHERE client_key IS NOT NULL DO NOTHING;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',true); END IF;
  UPDATE bricklab.support_cases SET status=CASE WHEN p_action='admin_reply' THEN 'working' ELSE status END,updated_at=now(),first_reply_at=CASE WHEN p_action='admin_reply' THEN coalesce(first_reply_at,now()) ELSE first_reply_at END WHERE id=cid;
 END IF;
 RETURN jsonb_build_object('ok',true);
END $$;

CREATE FUNCTION bricklab.control_user(p_action text,p_target uuid,p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE uid uuid:=nullif(current_setting('bricklab.user_id',true),'')::uuid;
 u bricklab.users; d bricklab.control_deletion_requests; reason text:=btrim(p_data->>'reason'); days integer;
BEGIN
 IF NOT bricklab.is_admin() THEN RETURN NULL; END IF;
 SELECT * INTO u FROM bricklab.users WHERE id=p_target;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_action='detail' THEN
  RETURN jsonb_build_object('createdAt',u.created_at,'blockedAt',u.blocked_at,
   'projects',(SELECT count(*) FROM bricklab.projects WHERE owner_id=p_target),
   'publicBuilds',(SELECT count(*) FROM bricklab.public_builds b JOIN bricklab.public_profiles p ON p.public_id=b.author_id WHERE p.user_id=p_target),
   'telegram',(SELECT EXISTS(SELECT 1 FROM bricklab.telegram_links WHERE user_id=p_target)),
   'deletion',(SELECT jsonb_build_object('reviewAfter',review_after,'reason',control_deletion_requests.reason) FROM bricklab.control_deletion_requests WHERE user_id=p_target),
   'temporaryUntil',(SELECT until_at FROM bricklab.control_temporary_blocks WHERE user_id=p_target),
   'notes',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (SELECT body,created_at AS "createdAt" FROM bricklab.control_notes WHERE user_id=p_target ORDER BY id DESC LIMIT 50)x),
   'history',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (SELECT action,detail,created_at AS "createdAt" FROM bricklab.control_log WHERE target_id=p_target ORDER BY id DESC LIMIT 50)x));
 END IF;
 IF p_action='note' THEN
  IF length(btrim(p_data->>'body')) NOT BETWEEN 1 AND 1000 THEN RETURN NULL; END IF;
  INSERT INTO bricklab.control_notes(user_id,actor_id,body) VALUES(p_target,uid,btrim(p_data->>'body'));
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF EXISTS(SELECT 1 FROM bricklab.admin_accounts WHERE user_id=p_target) OR reason IS NULL OR length(reason) NOT BETWEEN 1 AND 500 THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_target::text,312042));
 SELECT * INTO u FROM bricklab.users WHERE id=p_target FOR UPDATE;
 SELECT * INTO d FROM bricklab.control_deletion_requests WHERE user_id=p_target;
 IF p_action='schedule_delete' THEN
  IF d.user_id IS NOT NULL THEN RETURN NULL; END IF;
  INSERT INTO bricklab.control_deletion_requests(user_id,actor_id,reason,previous_blocked_at) VALUES(p_target,uid,reason,u.blocked_at);
  UPDATE bricklab.users SET blocked_at=coalesce(blocked_at,now()) WHERE id=p_target;
  DELETE FROM bricklab.sessions WHERE user_id=p_target;
  DELETE FROM bricklab.account_tokens WHERE email=u.email;
 ELSIF p_action='restore' THEN
  IF d.user_id IS NULL THEN RETURN NULL; END IF;
  UPDATE bricklab.users SET blocked_at=d.previous_blocked_at WHERE id=p_target;
  DELETE FROM bricklab.control_deletion_requests WHERE user_id=p_target;
 ELSIF p_action='finalize_delete' THEN
  -- No unattended destructive cleanup. An administrator must review after the grace period.
  IF d.user_id IS NULL OR d.review_after>now() OR u.blocked_at IS NULL THEN RETURN NULL; END IF;
  -- Finance, team ownership, contest and referral history require a separate retention decision.
  IF EXISTS(SELECT 1 FROM bricklab.commerce_orders WHERE user_id=p_target)
   OR EXISTS(SELECT 1 FROM bricklab.store_test_orders WHERE user_id=p_target)
   OR EXISTS(SELECT 1 FROM bricklab.hub_promo_grants WHERE user_id=p_target)
   OR EXISTS(SELECT 1 FROM bricklab.engineering_entries WHERE owner_id=p_target)
   OR EXISTS(SELECT 1 FROM bricklab.bureaus WHERE owner_id=p_target)
   OR EXISTS(SELECT 1 FROM bricklab.referral_claims WHERE inviter_id=p_target OR invited_id=p_target)
   OR EXISTS(SELECT 1 FROM bricklab.project_revisions r JOIN bricklab.projects p ON p.id=r.project_id WHERE (r.author_id=p_target AND p.owner_id<>p_target) OR (p.owner_id=p_target AND r.author_id<>p_target))
   OR EXISTS(SELECT 1 FROM bricklab.project_members m JOIN bricklab.projects p ON p.id=m.project_id WHERE p.owner_id=p_target AND m.user_id<>p_target)
   OR EXISTS(SELECT 1 FROM bricklab.public_builds b JOIN bricklab.public_profiles p ON p.public_id=b.author_id WHERE p.user_id=p_target AND cardinality(b.coauthor_ids)>0)
   OR EXISTS(SELECT 1 FROM bricklab.public_builds b JOIN bricklab.public_profiles p ON p.user_id=p_target WHERE p.public_id=ANY(b.coauthor_ids))
   THEN RETURN jsonb_build_object('ok',false,'error','retention_review_required'); END IF;
  BEGIN
   DELETE FROM bricklab.projects WHERE owner_id=p_target;
   DELETE FROM bricklab.account_tokens WHERE email=u.email;
   DELETE FROM bricklab.users WHERE id=p_target;
   IF NOT FOUND THEN RAISE EXCEPTION 'missing account'; END IF;
   INSERT INTO bricklab.control_log(actor_id,target_id,action,detail) VALUES(uid,p_target,p_action,reason);
   RETURN jsonb_build_object('ok',true);
  EXCEPTION WHEN foreign_key_violation THEN
   RETURN jsonb_build_object('ok',false,'error','retention_review_required');
  END;
 ELSIF p_action='temporary_block' THEN
  IF d.user_id IS NOT NULL OR u.blocked_at IS NOT NULL THEN RETURN NULL; END IF;
  days:=(p_data->>'days')::integer;IF days NOT IN (1,3,7,30) THEN RETURN NULL; END IF;
  UPDATE bricklab.users SET blocked_at=now() WHERE id=p_target;
  INSERT INTO bricklab.control_temporary_blocks(user_id,until_at) VALUES(p_target,now()+make_interval(days=>days));
  DELETE FROM bricklab.sessions WHERE user_id=p_target;
  DELETE FROM bricklab.account_tokens WHERE email=u.email;
 ELSE RETURN NULL; END IF;
 INSERT INTO bricklab.control_log(actor_id,target_id,action,detail) VALUES(uid,p_target,p_action,reason);
 RETURN jsonb_build_object('ok',true);
END $$;
CREATE FUNCTION bricklab.control_cleanup() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE r record;
BEGIN
 FOR r IN SELECT user_id FROM bricklab.control_temporary_blocks WHERE until_at<=now() LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended(r.user_id::text,312042));
  IF EXISTS(SELECT 1 FROM bricklab.control_temporary_blocks WHERE user_id=r.user_id AND until_at<=now()) AND NOT EXISTS(SELECT 1 FROM bricklab.control_deletion_requests WHERE user_id=r.user_id) THEN
   UPDATE bricklab.users SET blocked_at=NULL WHERE id=r.user_id;
   DELETE FROM bricklab.control_temporary_blocks WHERE user_id=r.user_id;
  END IF;
 END LOOP;
 DELETE FROM bricklab.support_cases WHERE user_id IS NULL AND updated_at<now()-interval '90 days';
END $$;
-- Prevent ordinary unblock from bypassing a deletion request or leaving a stale temporary timer.
CREATE OR REPLACE FUNCTION bricklab.admin_account_action(target uuid,operation text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT bricklab.is_admin() THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF operation NOT IN ('block','unblock','revoke_sessions') OR EXISTS(SELECT 1 FROM bricklab.admin_accounts WHERE user_id=target) THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(target::text,312042));
 IF NOT EXISTS(SELECT 1 FROM bricklab.users WHERE id=target) THEN RETURN false; END IF;
 IF operation IN ('block','unblock') AND EXISTS(SELECT 1 FROM bricklab.control_deletion_requests WHERE user_id=target) THEN RETURN false; END IF;
 IF operation='block' THEN UPDATE bricklab.users SET blocked_at=coalesce(blocked_at,now()) WHERE id=target;
 ELSIF operation='unblock' THEN UPDATE bricklab.users SET blocked_at=NULL WHERE id=target; END IF;
 IF operation IN ('block','unblock') THEN DELETE FROM bricklab.control_temporary_blocks WHERE user_id=target; END IF;
 IF operation IN ('block','revoke_sessions') THEN DELETE FROM bricklab.sessions WHERE user_id=target; END IF;
 IF operation='block' THEN DELETE FROM bricklab.account_tokens WHERE email=(SELECT email FROM bricklab.users WHERE id=target); END IF;
 RETURN true;
END $$;
CREATE FUNCTION bricklab.control_announcement(p_action text,p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE uid uuid:=nullif(current_setting('bricklab.user_id',true),'')::uuid;
BEGIN
 IF uid IS NULL THEN RETURN NULL; END IF;
 IF p_action='publish' THEN
  IF NOT bricklab.is_admin() THEN RETURN NULL; END IF;
  INSERT INTO bricklab.control_announcements(actor_id,body,audience) VALUES(uid,btrim(p_data->>'body'),p_data->>'audience');
  RETURN jsonb_build_object('ok',true);
 ELSIF p_action='read' THEN
  INSERT INTO bricklab.control_announcement_reads(user_id,announcement_id) SELECT uid,id FROM bricklab.control_announcements a WHERE a.id=(p_data->>'id')::bigint AND (a.audience='all' OR EXISTS(SELECT 1 FROM bricklab.users WHERE id=uid AND email_verified_at IS NOT NULL)) ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('ok',true);
 ELSIF p_action='list' THEN
  RETURN jsonb_build_object('items',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (SELECT a.id::text,a.body,a.created_at AS "createdAt",EXISTS(SELECT 1 FROM bricklab.control_announcement_reads r WHERE r.user_id=uid AND r.announcement_id=a.id) AS read FROM bricklab.control_announcements a WHERE a.audience='all' OR EXISTS(SELECT 1 FROM bricklab.users WHERE id=uid AND email_verified_at IS NOT NULL) ORDER BY a.id DESC LIMIT 50)x));
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION bricklab.support_control(text,text,jsonb),bricklab.control_user(text,uuid,jsonb),bricklab.control_cleanup(),bricklab.control_announcement(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bricklab.support_control(text,text,jsonb),bricklab.control_user(text,uuid,jsonb),bricklab.control_cleanup(),bricklab.control_announcement(text,jsonb) TO bricklab_app;
