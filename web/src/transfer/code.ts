/**
 * The codes that move data between devices, in Crockford base32 (no I, L, O, U, so they survive
 * being read aloud or typed from a screen), shown in groups of five. 256 is a multiple of 32, so a
 * random byte maps to a symbol without bias. A one-time code has 10 symbols = 50 bits.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CODE_LENGTH = 10;

export const generateCode = (length = CODE_LENGTH): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
};

export const formatCode = (code: string): string => code.match(/.{1,5}/g)!.join('-');

/**
 * What the user typed, as the canonical code, or null if it cannot be one. Case, spaces and
 * dashes are ignored, and the look-alikes are folded the Crockford way (O→0, I/L→1).
 */
export const normalizeCode = (input: string, length = CODE_LENGTH): string | null => {
  const code = input
    .toUpperCase()
    .replace(/[\s-]+/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  return code.length === length && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
};
