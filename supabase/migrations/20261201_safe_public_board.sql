
CREATE TABLE IF NOT EXISTS public.keiko_public_board (
  id text PRIMARY KEY DEFAULT 'primary' CHECK (id='primary'),
  business_name text NOT NULL DEFAULT 'SUSHI KEIKO',
  whatsapp text NOT NULL DEFAULT '',
  products jsonb NOT NULL DEFAULT '[]'::jsonb,
  tables jsonb NOT NULL DEFAULT '[]'::jsonb,
  orders jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.keiko_public_board ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.keiko_public_board FROM anon, authenticated;
GRANT SELECT ON public.keiko_public_board TO anon, authenticated;
DROP POLICY IF EXISTS keiko_board_read_public ON public.keiko_public_board;
CREATE POLICY keiko_board_read_public ON public.keiko_public_board
  FOR SELECT TO anon, authenticated USING (id='primary');
CREATE SCHEMA IF NOT EXISTS keiko_private;
CREATE OR REPLACE FUNCTION keiko_private.sync_public_board()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  INSERT INTO public.keiko_public_board
    (id,business_name,whatsapp,products,tables,orders,updated_at)
  VALUES
  (
    'primary',
    COALESCE(NULLIF(NEW.payload #>> '{settings,businessName}',''),'SUSHI KEIKO'),
    COALESCE(NEW.payload #>> '{settings,whatsapp}',''),
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id',p->'id','name',p->'name','description',p->'description',
        'category',p->'category','price',p->'price','image',p->'image',
        'available',true,'special',COALESCE(p->'special','false'::jsonb)
      ))
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.payload->'products')='array'
        THEN NEW.payload->'products' ELSE '[]'::jsonb END) AS p
      WHERE p->>'available'='true'
    ),'[]'::jsonb),
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id',t->'id','name',t->'name','active',true
      ))
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.payload->'tables')='array'
        THEN NEW.payload->'tables' ELSE '[]'::jsonb END) AS t
      WHERE t->>'active'='true'
    ),'[]'::jsonb),
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id',o->'id','tableId',o->'tableId','origin',o->'origin',
        'status',o->'status'
      ))
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.payload->'orders')='array'
        THEN NEW.payload->'orders' ELSE '[]'::jsonb END) AS o
      WHERE o->>'status' IN ('approved','preparing','ready')
    ),'[]'::jsonb),
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    business_name=EXCLUDED.business_name,whatsapp=EXCLUDED.whatsapp,
    products=EXCLUDED.products,tables=EXCLUDED.tables,orders=EXCLUDED.orders,
    updated_at=EXCLUDED.updated_at;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION keiko_private.sync_public_board() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS keiko_publish_safe_board ON public.keiko_app_state;
CREATE TRIGGER keiko_publish_safe_board
  AFTER INSERT OR UPDATE OF payload ON public.keiko_app_state
  FOR EACH ROW EXECUTE FUNCTION keiko_private.sync_public_board();
