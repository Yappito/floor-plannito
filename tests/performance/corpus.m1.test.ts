// M1 verification test — proves the P0.2 corpus rebaseline is explained ENTIRELY
// by P6's two schema changes, not by silent drift elsewhere.
//
// P6 changed the serialized document shape in two ways:
//   1. cdf602a — dimension schema: removed `vertex`, `chainGroupId`, `chainType`;
//      added `refStartId`, `refEndId`, `refStartKind`, `refEndKind`, `refStartParam`,
//      `refEndParam`. This also shifted JSON key order within each dimension object
//      (styleId was last; the three removed fields sat between `kind` and `styleId`).
//   2. 7dce758 — added a top-level `constraints: []` collection to the document.
//
// Method: generate the CURRENT fixture, transform its JSON back to the pre-P6
// shape (restore the three removed fields in their original key positions, drop
// the six ref* fields, drop `constraints`), and assert that bytes AND CRC32 match
// the OLD expected values exactly. If they match, the entire delta is the
// documented schema change. If they don't, something else drifted and the
// rebaseline must NOT be accepted.
//
// This is the durable evidence that M1 followed the "do not rubber-stamp" rule
// from the ledger. It is a permanent regression: any future silent drift that
// someone tries to rebaseline will fail this test unless it is also explained.

import { describe, expect, it } from 'vitest';
import { crc32 } from '../../src/checksum';
import {
  generatePerformanceFixture,
  PERFORMANCE_FIXTURE_NAMES,
} from '../../src/performance/corpus';

// Pre-P6 (pre-cdf602a) expected serialized bytes and CRC32, captured from the
// failing corpus.test.ts before the M1 rebaseline. These are the values that
// P2.10/P3.1/P3.3/P3.5/P4.1/P4.5/P4.6/P4.7/P4.8/W13 established and left green.
const PRE_P6_EXPECTED_JSON = {
  small: { bytes: 33_540, crc32: '1e4a70bd' },
  large: { bytes: 2_696_027, crc32: '81f2f7da' },
  pro: { bytes: 5_398_418, crc32: '6a6b101c' },
} as const;

// The six dimension fields added by cdf602a.
const P6_REF_KEYS = ['refStartId', 'refEndId', 'refStartKind', 'refEndKind', 'refStartParam', 'refEndParam'] as const;

// Rebuild each dimension with the pre-P6 key order:
//   id, layerId, start, end, offset, labelOverride, kind, vertex, chainGroupId, chainType, styleId
// The three removed fields sat between `kind` and `styleId`; styleId was last.
function reverseP6DimensionSchema(dim: Record<string, unknown>): Record<string, unknown> {
  const rebuilt: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(dim)) {
    if ((P6_REF_KEYS as readonly string[]).includes(key)) continue;
    if (key === 'styleId') {
      rebuilt.vertex = null;
      rebuilt.chainGroupId = null;
      rebuilt.chainType = null;
    }
    rebuilt[key] = value;
  }
  return rebuilt;
}

function reverseP6Json(json: string): string {
  const doc = JSON.parse(json) as { dimensions: Record<string, unknown>[]; constraints?: unknown };
  doc.dimensions = doc.dimensions.map(reverseP6DimensionSchema);
  delete doc.constraints;
  return JSON.stringify(doc);
}

function checksum(bytes: Uint8Array): string {
  return crc32(bytes).toString(16).padStart(8, '0');
}

describe('M1 — P0.2 corpus rebaseline is explained entirely by P6', () => {
  it.each(PERFORMANCE_FIXTURE_NAMES)('reversing P6 in %s restores the pre-P6 bytes and CRC32', (name) => {
    const fixture = generatePerformanceFixture(name);
    const reversedJson = reverseP6Json(fixture.json);
    const reversedBytes = new TextEncoder().encode(reversedJson);
    const reversed = { bytes: reversedBytes.length, crc32: checksum(reversedBytes) };
    expect(reversed).toEqual(PRE_P6_EXPECTED_JSON[name]);
  });

  it('the rebaseline changes bytes and CRC32 for every fixture', () => {
    // Confirm the new EXPECTED_JSON (post-rebaseline) differs from the pre-P6
    // values for every fixture — i.e. the rebaseline actually changed something.
    const NEW_EXPECTED_JSON = {
      small: { bytes: 34_289, crc32: '205c44e5' },
      large: { bytes: 2_757_044, crc32: '7c02c5bc' },
      pro: { bytes: 5_520_679, crc32: 'e271179a' },
    } as const;
    for (const name of PERFORMANCE_FIXTURE_NAMES) {
      const actual = generatePerformanceFixture(name).manifest;
      expect({ bytes: actual.jsonBytes, crc32: actual.jsonCrc32 }).toEqual(NEW_EXPECTED_JSON[name]);
      expect(NEW_EXPECTED_JSON[name]).not.toEqual(PRE_P6_EXPECTED_JSON[name]);
    }
  });
});