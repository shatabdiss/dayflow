import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const accountConfigured = Boolean(
  url && URL.canParse(url) && /^https?:$/.test(new URL(url).protocol) &&
  publishableKey?.startsWith("sb_publishable_")
);

export function getSupabaseClient() {
  if (!accountConfigured || typeof window === "undefined") return null;
  return window.dayflowSupabaseClient ??= createClient(url, publishableKey, {
    auth: {
      storageKey: "dayflow-auth",
      persistSession: true,
      autoRefreshToken: true,
      flowType: "pkce",
      detectSessionInUrl: false,
    },
  });
}
