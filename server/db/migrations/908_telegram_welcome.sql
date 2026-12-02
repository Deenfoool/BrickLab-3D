-- One invitation per account, across browsers and devices. No marketing opt-in.
CREATE TABLE bricklab.telegram_welcome_v1 (
  user_id uuid PRIMARY KEY REFERENCES bricklab.users(id) ON DELETE CASCADE,
  claimed_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON bricklab.telegram_welcome_v1 FROM PUBLIC,bricklab_app;
CREATE FUNCTION bricklab.claim_telegram_welcome_v1() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
DECLARE uid uuid:=nullif(current_setting('bricklab.user_id',true),'')::uuid;
BEGIN
  IF uid IS NULL OR NOT EXISTS(SELECT 1 FROM bricklab.users WHERE id=uid AND blocked_at IS NULL) THEN RETURN false; END IF;
  INSERT INTO bricklab.telegram_welcome_v1(user_id) VALUES(uid) ON CONFLICT DO NOTHING;
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION bricklab.claim_telegram_welcome_v1() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bricklab.claim_telegram_welcome_v1() TO bricklab_app;
