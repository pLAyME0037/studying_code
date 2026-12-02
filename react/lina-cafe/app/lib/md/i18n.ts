import type { MdConfig } from "@/app/lib/master-child";
import { MdCol } from "@/app/lib/md-flags";

// src/pos/i18n.c md_languages_columns + serve_pos_i18n (translations child)
// + create_language/update_language/soft_delete_language. is_default /
// is_active are 0/1 numerics: sql_num turns an empty input into 0 on
// INSERT; UPDATE keeps the stored value through COALESCE(NULLIF(...)).
export const MD_I18N: MdConfig = {
  table: "languages",
  title: "Languages",
  path: "/pos/i18n",
  crudPath: "/pos/i18n",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    { name: "code", label: "Code", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "name", label: "Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "is_default", label: "Default", flags: MdCol.NUM | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "is_active", label: "Active", flags: MdCol.NUM | MdCol.DISPLAY | MdCol.REQUIRED },
  ],
  children: [
    {
      table: "translations",
      title: "Strings",
      fkColumn: "language_id",
      fkLabel: "Language",
      fkCondition: null,
      crudPath: "/pos/translations",
      softDelete: true,
      // i18n.c md_translation_columns = key/value only (no id-code column).
      codeField: null,
      columns: [
        { name: "trans_key", label: "Key", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
        { name: "trans_value", label: "Value", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
      ],
      fkOptionsSql: "SELECT id, name FROM languages WHERE id = ?;",
      fkTable: "languages",
      fkLabelCol: "name",
    },
  ],
  // i18n.c lng_fields/lng_opt_fields + sql_num on the two flags.
  write: {
    singular: "language",
    fallback: "/pos_i18n",
    required: ["code", "name"],
    optional: ["is_default", "is_active"],
    cols: ["code", "name", "is_default", "is_active"],
    numKeys: ["is_default", "is_active"],
    softDelete: true,
  },
};

// src/pos/translations.c create_translation/update_translation/
// soft_delete_translation: the Strings child tab of /pos/i18n.
// create_translation binds fields[2] (language_id) first, then the key and
// value — so `cols` is the INSERT bind order; the parent is sql_fgsv
// (empty -> NULL). update_translation re-points only key and value.
export const MD_TRANSLATIONS: MdConfig = {
  table: "translations",
  title: "Strings",
  path: "/pos/translations",
  crudPath: "/pos/translations",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    { name: "trans_key", label: "Key", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "trans_value", label: "Value", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
  ],
  children: [],
  // translations.c trn_fields/trn_opt_fields.
  write: {
    singular: "translation",
    fallback: "/pos_translations",
    required: ["trans_key", "trans_value"],
    optional: ["language_id"],
    cols: ["language_id", "trans_key", "trans_value"],
    numKeys: [],
    insertSql:
      "INSERT INTO translations (language_id, trans_key, trans_value) VALUES (NULLIF(?, ''), ?, ?);",
    updateCols: ["trans_key", "trans_value"],
    softDelete: true,
  },
};
