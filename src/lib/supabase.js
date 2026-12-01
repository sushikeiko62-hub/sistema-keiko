/** Alias de compatibilidad: un único cliente Supabase y una sola sesión Auth. */
import {supabase} from '../servicios/supabase';
export {supabase};
export const cloudConfigured=Boolean(supabase);
