import { NextResponse, connection } from "next/server";
import { exportStockCsv } from "@/app/lib/stock-csv";
import { getSessionUser } from "@/app/lib/auth";
import { appendExportLog } from "@/app/lib/stock-import";

export async function GET() {
  await connection();
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const csvContent = await exportStockCsv();
    appendExportLog({
      kind: "stocks",
      fileName: "stocks.csv",
      body: csvContent,
      userId: user.id,
    });
    return new NextResponse(csvContent, {
      headers: {
        "Content-Disposition": 'attachment; filename="stocks.csv"',
        "Content-Type": "text/csv; charset=utf-8",
      },
    });
  } catch (error) {
    console.error("CSV export error:", error);
    return NextResponse.json(
      { error: "Failed to export CSV" },
      { status: 500 }
    );
  }
}
