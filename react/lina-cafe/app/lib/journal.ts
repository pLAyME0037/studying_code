import { randomUUID } from "node:crypto";
import { db, queryOne } from "./db";

// Double-entry posting for lina-cafe's 0018_journal schema
// (journals + journal_lines + fiscal_periods). Mirrors webc_pos
// src/pos/journal.c rules: balanced lines, open fiscal period, postable
// accounts, DRAFT -> lines -> POSTED inside the caller's transaction.

export type JournalLineInput = {
  account_code: string;
  is_debit: boolean;
  amount_khr: number;
  memo?: string | null;
};

export type JournalResult = {
  status: "OK" | "NO_PERIOD" | "VIOLATION";
  id?: string;
  error?: string;
};

export type PostJournalInput = {
  orgUnitId: string;
  entryDate: string; // YYYY-MM-DD or full ISO
  sourceType: string; // POS_SALE, GRN, ADJUST, ...
  sourceId?: string | null;
  description: string;
  userId: string;
  lines: JournalLineInput[];
};

export function postJournal(input: PostJournalInput): JournalResult {
  const { orgUnitId, entryDate, sourceType, sourceId, description, userId, lines } = input;
  if (
    !orgUnitId ||
    !entryDate ||
    entryDate.length < 10 ||
    !sourceType ||
    !description ||
    !userId ||
    lines.length < 2
  ) {
    return {
      status: "VIOLATION",
      error: "journal_post: bad arguments (need >= 2 lines)",
    };
  }

  let debits = 0;
  let credits = 0;
  for (const l of lines) {
    if (!Number.isFinite(l.amount_khr) || l.amount_khr < 0) {
      return { status: "VIOLATION", error: "Journal line amount is invalid" };
    }
    if (l.is_debit) debits += l.amount_khr;
    else credits += l.amount_khr;
  }
  if (debits <= 0 || debits !== credits) {
    return {
      status: "VIOLATION",
      error: "Journal entry debits and credits must balance and exceed zero",
    };
  }

  const day = entryDate.slice(0, 10);
  const period = queryOne<{ id: string; status: string }>(
    "SELECT id, status FROM fiscal_periods " +
      "WHERE ? >= start_date AND ? <= end_date AND deleted_at IS NULL " +
      "ORDER BY start_date ASC LIMIT 1;",
    day,
    day,
  );
  if (!period?.id) {
    return { status: "NO_PERIOD", error: "No fiscal period covers " + day };
  }
  if (String(period.status).toUpperCase() !== "OPEN") {
    return {
      status: "VIOLATION",
      error: "Cannot post into non-OPEN fiscal period",
    };
  }

  // Resolve + validate every account before writing anything.
  const resolved: { accountId: string; isDebit: number; amount: number; memo: string | null }[] = [];
  for (const l of lines) {
    const acc = queryOne<{ id: string; is_postable: number; is_active: number }>(
      "SELECT id, is_postable, is_active FROM chart_of_accounts " +
        "WHERE (id = ? OR account_code = ?) AND deleted_at IS NULL LIMIT 1;",
      l.account_code,
      l.account_code,
    );
    if (!acc?.id || Number(acc.is_postable) === 0 || Number(acc.is_active) === 0) {
      return {
        status: "VIOLATION",
        error: `Journal entry contains non-postable or inactive account (${l.account_code})`,
      };
    }
    resolved.push({
      accountId: String(acc.id),
      isDebit: l.is_debit ? 1 : 0,
      amount: Math.round(l.amount_khr),
      memo: l.memo ?? null,
    });
  }

  const journalId = randomUUID();
  const postDate =
    entryDate.length <= 10 ? `${entryDate}T12:00:00.000Z` : entryDate;
  try {
    db.prepare(
      "INSERT INTO journals " +
        "(id, org_unit_id, fiscal_period_id, reference_type, reference_id, " +
        " description, posted_by, post_date, status) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT');",
    ).run(
      journalId,
      orgUnitId,
      String(period.id),
      sourceType,
      sourceId ?? null,
      description,
      userId,
      postDate,
    );
    const ins = db.prepare(
      "INSERT INTO journal_lines " +
        "(id, journal_id, account_id, is_debit, base_amount_khr, memo, sort_order) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?);",
    );
    resolved.forEach((l, i) => {
      ins.run(
        randomUUID(),
        journalId,
        l.accountId,
        l.isDebit,
        l.amount,
        l.memo,
        i + 1,
      );
    });
    db.prepare(
      "UPDATE journals SET status = 'POSTED', " +
        "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') " +
        "WHERE id = ? AND status = 'DRAFT';",
    ).run(journalId);
  } catch (e) {
    return {
      status: "VIOLATION",
      error: e instanceof Error ? e.message : "Could not post journal entry",
    };
  }
  return { status: "OK", id: journalId };
}

export function accountId(code: string): string {
  return queryOne<{ id: string }>(
    "SELECT id FROM chart_of_accounts WHERE account_code = ? AND deleted_at IS NULL LIMIT 1;",
    code,
  )?.id ?? code;
}
