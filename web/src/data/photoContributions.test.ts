import { describe, expect, it } from 'vitest';
import { contributionName } from './photoContributions';

// The same pattern as the bucket's insert policy in supabase/migrations/20261128000000_photo_contributions.sql.
const POLICY_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9-]+){1,12}\.jpg$/;

describe('contributionName', () => {
  it('lists each food once, sorted, in a name the bucket accepts', () => {
    const name = contributionName('0b8e6c1e-3f5a-4c2b-9d7e-1a2b3c4d5e6f', ['tomato-sauce', 'pasta', 'pasta', 'other']);
    expect(name).toBe('0b8e6c1e-3f5a-4c2b-9d7e-1a2b3c4d5e6f.other.pasta.tomato-sauce.jpg');
    expect(name).toMatch(POLICY_NAME);
  });
});
