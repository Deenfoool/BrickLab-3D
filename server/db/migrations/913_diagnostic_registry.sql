-- Read-only aggregation input. Only administrators may read recent diagnostic attachments.
CREATE FUNCTION bricklab.control_diagnostic_reports(p_days integer)
RETURNS TABLE("caseId" uuid,"caseNumber" text,"attachmentId" uuid,"createdAt" timestamptz,data text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bricklab AS $$
BEGIN
 IF NOT coalesce(bricklab.is_admin(),false) THEN
  RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';
 END IF;
 IF p_days IS NULL OR p_days NOT IN (1,7,30) THEN
  RAISE EXCEPTION 'invalid period' USING ERRCODE='22023';
 END IF;
 RETURN QUERY
 SELECT a.case_id,c.number::text,a.id,a.created_at,encode(a.data,'base64')
 FROM bricklab.support_attachments a JOIN bricklab.support_cases c ON c.id=a.case_id
 WHERE a.name='bricklab-diagnostics.json' AND a.mime='application/json'
 AND a.created_at>=now()-make_interval(days=>p_days)
 AND octet_length(a.data)<=65536
 ORDER BY a.created_at DESC,a.id DESC LIMIT 251;
END $$;
REVOKE ALL ON FUNCTION bricklab.control_diagnostic_reports(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bricklab.control_diagnostic_reports(integer) TO bricklab_app;
