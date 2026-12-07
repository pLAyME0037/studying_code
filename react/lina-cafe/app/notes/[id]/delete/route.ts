import type { NextRequest } from "next/server";
import { db } from "@/app/lib/db";
import { dbRun, errorPage, idValid, redirect302 } from "@/app/lib/crud";
import {
  auditActor,
  auditLog,
  auditRequestFromNext,
  auditSnapshot,
} from "@/app/lib/audit";

// POST /notes/<id>/delete — webc_pos SERVE_DELETE(notes): invalid id ->
// 404, one txn, 302 back to /notes.
type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params): Promise<Response> {
  const { id } = await params;
  if (!idValid(id)) return errorPage(404, "404 Not Found");

  const actor = await auditActor();
  const reqInfo = auditRequestFromNext(request);
  const msg = dbRun(() => {
    const oldValues = auditSnapshot("Notes", id);
    db.prepare("DELETE FROM Notes WHERE id = ?;").run(id);
    auditLog({
      request: reqInfo,
      table: "notes",
      recordId: id,
      action: "DELETE",
      oldValues,
      actor,
    });
  });
  if (msg !== null) return errorPage(500, "500 Internal Server Error");
  return redirect302(request, "/notes");
}

export async function GET(): Promise<Response> {
  return errorPage(404, "404 Not Found");
}
