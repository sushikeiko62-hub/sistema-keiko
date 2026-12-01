// Conexión central a Supabase para la futura migración de los módulos React.
// No introducir aquí claves secretas ni service_role.
import { createClient } from '@supabase/supabase-js';
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const supabase = url && key ? createClient(url, key) : null;
export const cloudConfigured = Boolean(supabase);
