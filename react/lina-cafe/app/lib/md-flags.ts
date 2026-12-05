// One bitmask per column/field, shared shape with webc_pos's MD_Column
// flags. The low three bits hold the input kind (mutually exclusive); the
// bits above are independent booleans. Adding a property touches one bit
// constant instead of another struct member / boolean in both codebases.
//
// webc_pos uses the same kind enum but a different boolean map:
//   NULLABLE=1<<3, FK_CASCADE=1<<4, HIDDEN=1<<5, COMPUTED=1<<6,
//   FORM_ONLY=1<<7
// (REQUIRED here is the inverse of webc's NULLABLE; DISPLAY here is the
// inverse of webc's FORM_ONLY).
export const MdCol = {
  // Kind (low 3 bits) — same order as webc_pos Col_Type.
  TEXT: 0,
  NUM: 1,
  DATE: 2,
  TEXTAREA: 3,
  FK_SELECT: 4,
  INPUT_SELECT: 5,
  IMG: 6,
  COMPOSITE: 7,
  TYPE_MASK: 0b111,

  // Booleans.
  DISPLAY: 1 << 3, // thead + query box + data cell (else form-only)
  REQUIRED: 1 << 4, // HTML required on the form input
  COMPUTED: 1 << 5, // display-only, no form input
  HIDDEN: 1 << 6, // never a query box (searchable=false)
  FK_CASCADE: 1 << 7, // scoped four-level geo picker leaf
} as const;

export function mdKind(flags: number | undefined): number {
  return (flags ?? 0) & MdCol.TYPE_MASK;
}

export function mdHas(flags: number | undefined, bit: number): boolean {
  return ((flags ?? 0) & bit) !== 0;
}
