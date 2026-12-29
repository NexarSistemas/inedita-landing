import { createClient } from 'npm:@supabase/supabase-js@2.121.0';
import { resendWebhookHandler } from './handler.js';

Deno.serve(resendWebhookHandler({
  webhookSecret: () => Deno.env.get('RESEND_WEBHOOK_SECRET'),
  unsubscribeSecret: () => Deno.env.get('EMAIL_UNSUBSCRIBE_SECRET'),
  unsubscribePage: () => Deno.env.get('EMAIL_UNSUBSCRIBE_PAGE_URL'),
  database: () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }),
}));
