-- Preserve all existing event kinds, including kinds added by other features.
DO $$ DECLARE existing text; BEGIN
 SELECT pg_get_expr(conbin,conrelid) INTO existing FROM pg_constraint WHERE conrelid='bricklab.notification_outbox'::regclass AND conname='notification_outbox_kind_check';
 IF existing IS NULL THEN RAISE EXCEPTION 'missing notification kind check'; END IF;
 EXECUTE 'ALTER TABLE bricklab.notification_outbox DROP CONSTRAINT notification_outbox_kind_check';
 EXECUTE format('ALTER TABLE bricklab.notification_outbox ADD CONSTRAINT notification_outbox_kind_check CHECK ((%s) OR kind IN (''engineering_entry'',''engineering_appeal'',''engineering_finalized'',''referral_claim''))',existing);
END $$;
CREATE FUNCTION bricklab.league_notify() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
BEGIN
 IF TG_TABLE_NAME='engineering_entries' THEN
  IF TG_OP='INSERT' THEN PERFORM bricklab.enqueue_admin_event('engineering_entry:'||NEW.id,'engineering_entry','{}'::jsonb);
  ELSIF OLD.appeal IS NULL AND NEW.appeal IS NOT NULL THEN PERFORM bricklab.enqueue_admin_event('engineering_appeal:'||NEW.id,'engineering_appeal','{}'::jsonb); END IF;
 ELSIF TG_TABLE_NAME='engineering_seasons' THEN
  IF OLD.finalized_at IS NULL AND NEW.finalized_at IS NOT NULL THEN PERFORM bricklab.enqueue_admin_event('engineering_finalized:'||NEW.id,'engineering_finalized','{}'::jsonb); END IF;
 ELSIF TG_TABLE_NAME='referral_claims' THEN
  PERFORM bricklab.enqueue_admin_event('referral_claim:'||NEW.id,'referral_claim','{}'::jsonb);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION bricklab.league_notify() FROM PUBLIC,bricklab_app;
CREATE TRIGGER league_entry_notice AFTER INSERT OR UPDATE OF appeal ON bricklab.engineering_entries FOR EACH ROW EXECUTE FUNCTION bricklab.league_notify();
CREATE TRIGGER league_final_notice AFTER UPDATE OF finalized_at ON bricklab.engineering_seasons FOR EACH ROW EXECUTE FUNCTION bricklab.league_notify();
CREATE TRIGGER league_referral_notice AFTER INSERT ON bricklab.referral_claims FOR EACH ROW EXECUTE FUNCTION bricklab.league_notify();
