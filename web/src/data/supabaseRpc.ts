import { supabaseHeaders } from './supabaseHeaders';

/** The signed-in user's token, or null. */
export type AccessToken = () => Promise<string | null>;

/** Calls the database function [name] as the signed-in user. */
export type Rpc = <T>(name: string, args: Record<string, unknown>) => Promise<T>;

/** Database functions over PostgREST, for signed-in users only. Plain fetch: no SDK. */
export const accountRpc = (url: string, key: string, token: AccessToken, fetchImpl: typeof fetch = (...args) => fetch(...args)): Rpc =>
  async <T>(name: string, args: Record<string, unknown>) => {
    const bearer = await token();
    if (!bearer) throw new Error('not signed in');
    const response = await fetchImpl(`${url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...supabaseHeaders(key, bearer) },
      body: JSON.stringify(args),
    });
    if (!response.ok) throw new Error(`${name} failed: ${response.status} ${await response.text()}`);
    const text = await response.text();
    return (text ? JSON.parse(text) : null) as T;
  };
