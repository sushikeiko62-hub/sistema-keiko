
-- Copias de seguridad internas diarias; NO sustituyen respaldos externos del proyecto.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE TABLE IF NOT EXISTS keiko_private.state_daily_snapshots(
  snapshot_date date PRIMARY KEY,
  revision bigint NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE keiko_private.state_daily_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE keiko_private.state_daily_snapshots FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION keiko_private.take_daily_snapshot()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
BEGIN
  INSERT INTO keiko_private.state_daily_snapshots(snapshot_date,revision,payload)
  SELECT (now() AT TIME ZONE 'America/Caracas')::date, revision, payload
  FROM public.keiko_app_state WHERE id='primary'
  ON CONFLICT(snapshot_date) DO UPDATE SET
    revision=EXCLUDED.revision,
    payload=EXCLUDED.payload,
    created_at=now();
  DELETE FROM keiko_private.state_daily_snapshots
  WHERE snapshot_date < (now() AT TIME ZONE 'America/Caracas')::date - 60;
END;
$function$;
REVOKE ALL ON FUNCTION keiko_private.take_daily_snapshot() FROM PUBLIC,anon,authenticated;
SELECT cron.schedule('keiko-daily-state-snapshot','0 7 * * *','SELECT keiko_private.take_daily_snapshot()');
