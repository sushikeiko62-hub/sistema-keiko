/** Cliente público: RLS y Supabase Auth controlan los permisos reales. */
import { createClient } from '@supabase/supabase-js';
export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
export const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '';
export const cloudConfigured = Boolean(supabaseUrl && supabasePublishableKey);
export const supabase = cloudConfigured ? createClient(supabaseUrl, supabasePublishableKey) : null;