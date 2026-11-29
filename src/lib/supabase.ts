import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://mwixxkbszlzrqjvwhdri.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_xB7oO6xsbQKI8uvz-RPcuw_28lcEkBr';
export const SHOP_ID = 'DHANLAXMI-SHOP';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});
