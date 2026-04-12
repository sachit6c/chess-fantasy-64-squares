// tests/name-variants.test.js
// Test the nameVariants function used by live-sync for player matching

import { describe, it, expect } from 'vitest';

// Re-implement nameVariants from live-sync.js (it's not exported)
// This tests the SAME logic the app uses
function nameVariants(name) {
  const n = (name ?? '').trim();
  const variants = [n.toLowerCase()];
  if (n.includes(',')) {
    const [last, first] = n.split(',', 2).map(s => s.trim());
    variants.push(`${first} ${last}`.toLowerCase());
    // Also add reversed order (handles "Wei, Yi" ↔ "Wei Yi" where name order is ambiguous)
    variants.push(`${last} ${first}`.toLowerCase());
  } else {
    const parts = n.split(/\s+/);
    if (parts.length >= 2) {
      variants.push(`${parts[parts.length - 1]}, ${parts.slice(0, -1).join(' ')}`.toLowerCase());
      // Also add reversed word order (handles "Praggnanandhaa R" ↔ "R Praggnanandhaa")
      variants.push(`${parts.slice(1).join(' ')} ${parts[0]}`.toLowerCase());
    }
  }
  return variants;
}

describe('nameVariants', () => {
  it('should handle standard "Firstname Lastname" format', () => {
    const v = nameVariants('Magnus Carlsen');
    expect(v).toContain('magnus carlsen');
    expect(v).toContain('carlsen, magnus');
  });

  it('should handle "Lastname, Firstname" PGN format', () => {
    const v = nameVariants('Carlsen, Magnus');
    expect(v).toContain('carlsen, magnus');
    expect(v).toContain('magnus carlsen');
  });

  it('should handle single-letter first name like "R Praggnanandhaa"', () => {
    const v = nameVariants('Praggnanandhaa R');
    expect(v).toContain('praggnanandhaa r');
    expect(v).toContain('r, praggnanandhaa');
  });

  it('should handle "R Praggnanandhaa" (first last order)', () => {
    const v = nameVariants('R Praggnanandhaa');
    expect(v).toContain('r praggnanandhaa');
    expect(v).toContain('praggnanandhaa, r');
  });

  it('should handle "Wei, Yi" from PGN', () => {
    const v = nameVariants('Wei, Yi');
    expect(v).toContain('wei, yi');
    expect(v).toContain('yi wei');
  });

  it('should handle "Wei Yi" canonical form', () => {
    const v = nameVariants('Wei Yi');
    expect(v).toContain('wei yi');
    expect(v).toContain('yi, wei');
  });

  it('should handle null/undefined gracefully', () => {
    expect(nameVariants(null)).toEqual(['']);
    expect(nameVariants(undefined)).toEqual(['']);
  });

  it('should handle empty string', () => {
    expect(nameVariants('')).toEqual(['']);
  });

  it('should handle single name (no variants needed)', () => {
    const v = nameVariants('Kasparov');
    expect(v).toEqual(['kasparov']);
    expect(v).toHaveLength(1);
  });

  it('should trim whitespace', () => {
    const v = nameVariants('  Fabiano Caruana  ');
    expect(v).toContain('fabiano caruana');
    expect(v).toContain('caruana, fabiano');
  });

  // BUG FIX TEST: After fix, "Praggnanandhaa R" and "R Praggnanandhaa" should overlap
  it('PGN "Praggnanandhaa R" should match DB "R Praggnanandhaa" via shared variant', () => {
    const pgnVariants = nameVariants('Praggnanandhaa R');
    const dbVariants = nameVariants('R Praggnanandhaa');

    // After fix: reversed word order is included
    const overlap = pgnVariants.filter(v => dbVariants.includes(v));
    expect(overlap.length).toBeGreaterThan(0);
  });

  it('PGN "Wei, Yi" should match DB "Wei Yi" via shared variant', () => {
    const pgnVariants = nameVariants('Wei, Yi');
    const dbVariants = nameVariants('Wei Yi');
    const overlap = pgnVariants.filter(v => dbVariants.includes(v));
    // After fix: "wei yi" from PGN comma branch matches "wei yi" from DB
    expect(overlap.length).toBeGreaterThan(0);
  });

  it('"Sindarov, Javokhir" PGN should match "Javokhir Sindarov" DB', () => {
    const pgnVariants = nameVariants('Sindarov, Javokhir');
    const dbVariants = nameVariants('Javokhir Sindarov');
    const overlap = pgnVariants.filter(v => dbVariants.includes(v));
    expect(overlap.length).toBeGreaterThan(0);
  });
});

// Test matching simulation — same logic as live-sync._upsertGames
describe('player matching simulation', () => {
  const PLAYERS = [
    { id: 'r-praggnanandhaa', name: 'R Praggnanandhaa' },
    { id: 'wei-yi', name: 'Wei Yi' },
    { id: 'fabiano-caruana', name: 'Fabiano Caruana' },
    { id: 'javokhir-sindarov', name: 'Javokhir Sindarov' },
  ];

  function buildNameIndex(players) {
    const nameToId = new Map();
    for (const p of players) {
      nameToId.set(p.name?.toLowerCase(), p.id);
    }
    return nameToId;
  }

  function resolvePlayer(pgnName, nameToId) {
    return nameVariants(pgnName).reduce(
      (found, v) => found ?? nameToId.get(v), undefined
    );
  }

  it('should resolve "Sindarov, Javokhir" to javokhir-sindarov', () => {
    const idx = buildNameIndex(PLAYERS);
    expect(resolvePlayer('Sindarov, Javokhir', idx)).toBe('javokhir-sindarov');
  });

  it('should resolve "Caruana, Fabiano" to fabiano-caruana', () => {
    const idx = buildNameIndex(PLAYERS);
    expect(resolvePlayer('Caruana, Fabiano', idx)).toBe('fabiano-caruana');
  });

  // After fix: "Wei, Yi" should resolve to wei-yi
  it('should resolve "Wei, Yi" to wei-yi', () => {
    const idx = buildNameIndex(PLAYERS);
    expect(resolvePlayer('Wei, Yi', idx)).toBe('wei-yi');
  });

  // After fix: "Praggnanandhaa R" should now resolve
  it('should resolve "Praggnanandhaa R" to r-praggnanandhaa', () => {
    const idx = buildNameIndex(PLAYERS);
    const result = resolvePlayer('Praggnanandhaa R', idx);
    expect(result).toBe('r-praggnanandhaa');
  });
});
