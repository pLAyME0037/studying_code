import { NextResponse, connection } from "next/server";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getSessionUser } from "@/app/lib/auth";
import {
  buildReportHtml,
  findReport,
  parseReportParams,
  reportCsv,
  runReport,
} from "@/app/lib/reports";

export async function GET(
  request: Request,
  ctx: { params: Promise<{ file: string[] }> },
) {
  await connection();
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { file } = await ctx.params;
  const name = file.join("/");
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const id = name.slice(0, dot);
  const ext = name.slice(dot + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(id)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!["html", "pdf", "docx", "csv", "json"].includes(ext)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const def = findReport(id);
  if (!def) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const url = new URL(request.url);
  const params = parseReportParams(url.searchParams, def);
  if (!params) {
    return NextResponse.json({ error: "Invalid range or period" }, { status: 400 });
  }

  const data = runReport(def, params);

  if (ext === "html") {
    const raw = url.searchParams.get("raw") === "1";
    if (!raw) {
      const target = new URL("/reports/view", url);
      target.searchParams.set("id", def.id);
      if (params.bucket) target.searchParams.set("period", params.bucket.value);
      if (/\{from\}/.test(def.sql ?? "")) {
        target.searchParams.set("from", params.from);
        target.searchParams.set("to", params.to);
      }
      return new NextResponse(null, {
        status: 303,
        headers: { Location: target.pathname + target.search },
      });
    }
    const html = buildReportHtml(def, params, data, { raw: true });
    return new NextResponse(html, {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  if (ext === "csv") {
    const body = reportCsv(def, data);
    return new NextResponse(body, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${def.id}.csv"`,
      },
    });
  }

  if (ext === "json") {
    return NextResponse.json({
      report: def.id,
      title: def.title,
      from: params.from,
      to: params.to,
      bucket: params.bucket?.value ?? null,
      columns: def.columns,
      rows: data.rawRows,
      totals: data.totals,
      generatedAt: new Date().toISOString(),
    });
  }

  // PDF / DOCX via LibreOffice; 502 when soffice is unavailable or fails.
  const html = buildReportHtml(def, params, data, { raw: false });
  const dir = mkdtempSync(path.join(tmpdir(), "lina-report-"));
  try {
    const inPath = path.join(dir, `${def.id}.html`);
    writeFileSync(inPath, html, "utf8");
    const profile = path.join(tmpdir(), "lina-soffice-profile");
    const result = spawnSync(
      "timeout",
      [
        "25",
        "soffice",
        "--headless",
        `-env:UserInstallation=file://${profile}`,
        "--convert-to",
        ext,
        "--outdir",
        dir,
        inPath,
      ],
      { encoding: "utf8" },
    );
    const outPath = path.join(/*turbopackIgnore: true*/ dir, `${def.id}.${ext}`);
    if (result.error || result.status !== 0 || !existsSync(/*turbopackIgnore: true*/ outPath)) {
      return NextResponse.json(
        { error: "Document conversion failed (LibreOffice unavailable)" },
        { status: 502 },
      );
    }
    const bytes = readFileSync(/*turbopackIgnore: true*/ outPath);
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "Content-Type":
          ext === "pdf"
            ? "application/pdf"
            : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${def.id}.${ext}"`,
      },
    });
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore cleanup errors */
    }
  }
}
