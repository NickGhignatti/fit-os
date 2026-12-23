/**
 * Who is asking, for a request to Supabase: the app's [key], and the signed-in user's [token] if any.
 * Publishable keys ("sb_publishable_…") go in `apikey` alone: only the older anon key is a JWT, and
 * can stand in as the bearer token.
 */
export const supabaseHeaders = (key: string, token: string | null = key.startsWith('eyJ') ? key : null): Record<string, string> => ({
  apikey: key, ...(token ? { authorization: `Bearer ${token}` } : {}),
});
