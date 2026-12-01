-- Exclusive Season 01 awards. No rows are granted by the migration.
INSERT INTO bricklab.achievement_definitions(id,definition) VALUES
('leagueSeason01Participant','{"id":"leagueSeason01Participant","ru":"Первопроходец · Season 01","en":"Pathfinder · Season 01","descRu":"Допущенная и оценённая работа первого инженерного чемпионата.","descEn":"Admitted and judged entry in the first engineering championship.","icon":"icon-flask","cat":"special","metric":null,"target":1,"xp":0,"rarity":"unique","hidden":true}'::jsonb),
('leagueSeason01Finalist','{"id":"leagueSeason01Finalist","ru":"Финалист · Season 01","en":"Finalist · Season 01","descRu":"Второе или третье место первого сезона.","descEn":"Second or third place in Season 01.","icon":"icon-trophy","cat":"special","metric":null,"target":1,"xp":0,"rarity":"unique","hidden":true}'::jsonb),
('leagueSeason01Champion','{"id":"leagueSeason01Champion","ru":"Чемпион · Season 01","en":"Champion · Season 01","descRu":"Первое место первого инженерного чемпионата.","descEn":"First place in the inaugural engineering championship.","icon":"icon-trophy","cat":"special","metric":null,"target":1,"xp":0,"rarity":"unique","hidden":true}'::jsonb);
CREATE OR REPLACE FUNCTION bricklab.admin_grant_achievement(p_target uuid,p_award text,p_reason text) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
 DECLARE uid uuid;
 BEGIN
 uid:=nullif(current_setting('bricklab.user_id',true),'')::uuid;
 IF NOT bricklab.is_admin() THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF p_award IN ('leagueSeason01Participant','leagueSeason01Finalist','leagueSeason01Champion') THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM bricklab.achievement_definitions WHERE id=p_award AND definition->>'metric' IS NULL) OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 450 THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_target::text,312042));
 IF NOT EXISTS(SELECT 1 FROM bricklab.users WHERE id=p_target AND blocked_at IS NULL) THEN RETURN false; END IF;
 INSERT INTO bricklab.workshop_awards(user_id,award) VALUES(p_target,p_award) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO bricklab.admin_audit(actor_id,action,target_id,reason) VALUES(uid,'grant_achievement',p_target,p_award||': '||btrim(p_reason));
 RETURN true;
 END; $$;

ALTER TABLE bricklab.achievement_appearance DROP CONSTRAINT achievement_appearance_style_check;
ALTER TABLE bricklab.achievement_appearance ADD CONSTRAINT achievement_appearance_style_check CHECK(style IN ('forge','masterwork','pioneer','starlight','marathon','academy','season-champion'));
CREATE OR REPLACE FUNCTION bricklab.equip_achievement_style(p_style text) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
 DECLARE uid uuid; required text;
 BEGIN
 uid:=nullif(current_setting('bricklab.user_id',true),'')::uuid;
 IF uid IS NULL OR NOT EXISTS(SELECT 1 FROM bricklab.users WHERE id=uid AND blocked_at IS NULL) THEN RETURN false; END IF;
 required:=CASE p_style WHEN 'forge' THEN 'gears' WHEN 'masterwork' THEN 'mega' WHEN 'pioneer' THEN 'founder' WHEN 'starlight' THEN 'recognition' WHEN 'marathon' THEN 'days90' WHEN 'academy' THEN 'academy' WHEN 'season-champion' THEN 'leagueSeason01Champion' END;
 IF p_style IS NOT NULL AND (required IS NULL OR NOT EXISTS(SELECT 1 FROM bricklab.workshop_awards WHERE user_id=uid AND award=required)) THEN RETURN false; END IF;
 INSERT INTO bricklab.achievement_appearance(user_id,style) VALUES(uid,p_style) ON CONFLICT(user_id) DO UPDATE SET style=excluded.style;
 RETURN true;
 END; $$;
REVOKE ALL ON FUNCTION bricklab.equip_achievement_style(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bricklab.equip_achievement_style(text) TO bricklab_app;

-- Issue only for ranked entries in the finalization transaction. Reuse disabled
-- internal promo grants to preserve paid subscription continuity and fiscal ledgers.
CREATE FUNCTION bricklab.engineering_issue_rewards(p_season text,p_actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE s bricklab.engineering_seasons%ROWTYPE; winner record; days integer; starts timestamptz; promo_code text;
BEGIN
 IF p_season<>'season-01' THEN RETURN; END IF;
 SELECT * INTO s FROM bricklab.engineering_seasons WHERE id=p_season;
 IF NOT FOUND OR s.finalized_at IS NOT NULL THEN RAISE EXCEPTION 'reward issue closed' USING ERRCODE='55000'; END IF;
 FOR winner IN SELECT owner_id,rank FROM bricklab.engineering_entries WHERE season_id=p_season AND rank IS NOT NULL AND owner_id IS NOT NULL ORDER BY owner_id LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended(winner.owner_id::text,312042));
  IF s.award_badges THEN
   INSERT INTO bricklab.workshop_awards(user_id,award) VALUES(winner.owner_id,'leagueSeason01Participant') ON CONFLICT DO NOTHING;
   IF winner.rank=1 THEN
    INSERT INTO bricklab.workshop_awards(user_id,award) VALUES(winner.owner_id,'leagueSeason01Champion') ON CONFLICT DO NOTHING;
   ELSIF winner.rank IN (2,3) THEN
    INSERT INTO bricklab.workshop_awards(user_id,award) VALUES(winner.owner_id,'leagueSeason01Finalist') ON CONFLICT DO NOTHING;
   END IF;
  END IF;
  IF s.award_plus AND winner.rank BETWEEN 1 AND 3 THEN
   days:=CASE winner.rank WHEN 1 THEN 90 WHEN 2 THEN 60 ELSE 30 END;
   promo_code:='EL-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,26));
   SELECT greatest(now(),coalesce((SELECT max(g.expires_at) FROM bricklab.commerce_grants g JOIN bricklab.commerce_orders o ON o.id=g.order_id AND o.user_id=g.user_id WHERE g.user_id=winner.owner_id AND g.kind='subscription' AND g.revoked_at IS NULL AND o.environment='live' AND o.status='succeeded'),now()),coalesce((SELECT max(expires_at) FROM bricklab.hub_promo_grants WHERE user_id=winner.owner_id),now())) INTO starts;
   INSERT INTO bricklab.hub_promos(code,days,max_uses,expires_at,created_by,disabled) VALUES(promo_code,days,1,now(),p_actor,true);
   INSERT INTO bricklab.hub_promo_grants(code,user_id,granted_at,expires_at) VALUES(promo_code,winner.owner_id,starts,starts+make_interval(days=>days));
   INSERT INTO bricklab.engineering_audit(season_id,actor_id,action,detail) VALUES(p_season,p_actor,'plus_awarded',jsonb_build_object('rank',winner.rank,'days',days));
  END IF;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION bricklab.engineering_issue_rewards(text,uuid) FROM PUBLIC,bricklab_app;
