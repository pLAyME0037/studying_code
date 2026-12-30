// One bitmask per column/field, shared shape with webc_pos's MD_Column
// flags. The low four bits hold the input kind (mutually exclusive); the
// bits above are independent booleans. Adding a property touches one bit
// constant instead of another struct member / boolean in both codebases.
//
// webc_pos uses the same kind enum and boolean map:
//   NULLABLE=1<<4, FK_CASCADE=1<<5, HIDDEN=1<<6, COMPUTED=1<<7,
//   FORM_ONLY=1<<8, RADIO=1<<9, CHECKBOX=1<<10
// (REQUIRED here is the inverse of webc's NULLABLE; DISPLAY here is the
// inverse of webc's FORM_ONLY).
export const MdCol = {
  // Kind (low 4 bits) — same order as webc_pos Col_Type.
  TEXT: 0,
  NUM: 1,
  DATE: 2,
  TIME: 3,
  TEXTAREA: 4,
  FK_SELECT: 5,
  INPUT_SELECT: 6,
  IMG: 7,
  COMPOSITE: 8,
  TYPE_MASK: 0b1111,

  // Booleans.
  REQUIRED: 1 << 4, // HTML required on the form input
  FK_CASCADE: 1 << 5, // scoped four-level geo picker leaf
  HIDDEN: 1 << 6, // never a query box (searchable=false)
  COMPUTED: 1 << 7, // display-only, no form input
  DISPLAY: 1 << 8, // thead + query box + data cell (else form-only)
  RADIO: 1 << 9, // fixed choices[] render as radio group
  CHECKBOX: 1 << 10, // binary choices[] render as checkbox
} as const;

export function mdKind(flags: number | undefined): number {
  return (flags ?? 0) & MdCol.TYPE_MASK;
}

export function mdHas(flags: number | undefined, bit: number): boolean {
  return ((flags ?? 0) & bit) !== 0;
}
