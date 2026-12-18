import { createClient } from '@supabase/supabase-js'
import { recoveryLocation } from './recovery'

const recoveryPath = recoveryLocation(window.location.href, import.meta.env.BASE_URL)
if (recoveryPath) window.history.replaceState(window.history.state, '', recoveryPath)

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY,
  {
    auth: {
      detectSessionInUrl: true,
      persistSession: true,
      autoRefreshToken: true,
    }
  }
)
