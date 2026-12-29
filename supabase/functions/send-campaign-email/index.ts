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
  database() {
    return createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth });
  },
  unsubscribeConfig: () => ({
    secret: Deno.env.get('EMAIL_UNSUBSCRIBE_SECRET'),
    page: Deno.env.get('EMAIL_UNSUBSCRIBE_PAGE_URL'),
    supabaseUrl: url,
  }),
  apiKey: () => Deno.env.get('RESEND_API_KEY'),
}));
