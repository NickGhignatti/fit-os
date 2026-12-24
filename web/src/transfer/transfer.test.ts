import { describe, expect, it } from 'vitest';
import { supabaseHeaders } from '../data/supabaseHeaders';
import { formatCode, generateCode, normalizeCode } from './code';
import { deriveKeys, open, seal } from './crypto';

describe('codes', () => {
  it('generates canonical codes that survive formatting and normalising', () => {
    const code = generateCode(10);
    expect(code).toHaveLength(10);
    expect(normalizeCode(formatCode(code), 10)).toBe(code);
    expect(new Set(Array.from({ length: 50 }, () => generateCode(10))).size).toBe(50);
  });

  it('forgives case, spaces, dashes and look-alikes', () => {
    expect(normalizeCode(' k7qm2-x9rta ', 10)).toBe('K7QM2X9RTA');
    expect(normalizeCode('OIL00-OIL00', 10)).toBe('0110001100');
  });

  it('rejects anything that cannot be a code', () => {
    expect(normalizeCode('', 10)).toBeNull();
    expect(normalizeCode('K7QM2', 10)).toBeNull();
    expect(normalizeCode('K7QM2-X9RTAA', 10)).toBeNull();
    expect(normalizeCode('K7QM2-X9RT!', 10)).toBeNull();
    expect(normalizeCode('UUUUU-UUUUU', 10)).toBeNull(); // U is not in the alphabet
  });
});

describe('crypto', () => {
  it('derives a stable 64-hex id per code, different for different codes', async () => {
    const a = await deriveKeys('K7QM2X9RTA');
    expect(a.id).toMatch(/^[0-9a-f]{64}$/);
    expect((await deriveKeys('K7QM2X9RTA')).id).toBe(a.id);
    expect((await deriveKeys('K7QM2X9RTB')).id).not.toBe(a.id);
  });

  it('round-trips text, and the id does not reveal the key', async () => {
    const { key } = await deriveKeys('K7QM2X9RTA');
    const sealed = await seal('héllo wörld '.repeat(50), key);
    expect(sealed).not.toContain('llo');
    expect(await open(sealed, key)).toBe('héllo wörld '.repeat(50));
  });

  it('refuses a wrong key and tampered data', async () => {
    const { key } = await deriveKeys('K7QM2X9RTA');
    const other = await deriveKeys('K7QM2X9RTB');
    const sealed = await seal('secret', key);
    expect(await open(sealed, other.key)).toBeNull();
    const flipped = sealed.slice(0, -4) + (sealed.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    expect(await open(flipped, key)).toBeNull();
    expect(await open('not base64 !!', key)).toBeNull();
  });
});

it('sends a publishable key to Supabase as apikey only, and a legacy JWT key also as bearer', () => {
  expect(supabaseHeaders('sb_publishable_abc')).toEqual({ apikey: 'sb_publishable_abc' });
  expect(supabaseHeaders('eyJhbGciOi.payload.sig')).toEqual({ apikey: 'eyJhbGciOi.payload.sig', authorization: 'Bearer eyJhbGciOi.payload.sig' });
});
