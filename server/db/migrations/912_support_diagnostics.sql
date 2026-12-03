-- Diagnostic attachments have shorter retention than ordinary support messages.
CREATE FUNCTION bricklab.control_diagnostics_cleanup() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
 DELETE FROM bricklab.support_attachments WHERE name='bricklab-diagnostics.json' AND mime='application/json' AND created_at<now()-interval '30 days';
$$;
REVOKE ALL ON FUNCTION bricklab.control_diagnostics_cleanup() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bricklab.control_diagnostics_cleanup() TO bricklab_app;
