import { createClient } from 'npm:@supabase/supabase-js@2.121.0';
import { campaignEmailHandler } from './handler.js';

const url = Deno.env.get('SUPABASE_URL')!;
const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };

Deno.serve(campaignEmailHandler({
  userClient(token: string) {
    return createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      auth, global: { headers: { Authorization: 'Bearer ' + token } },
    });
  },
  deliveries() {
    return createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth })
      .from('landing_campaign_email_deliveries');
  },
  apiKey: () => Deno.env.get('RESEND_API_KEY'),
}));
