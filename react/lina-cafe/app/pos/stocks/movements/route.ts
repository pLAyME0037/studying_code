import { NextResponse, connection } from "next/server";
import { exportStockMovementsCsv } from "@/app/lib/stock-csv";
import { getSessionUser } from "@/app/lib/auth";
import { appendExportLog } from "@/app/lib/stock-import";

export async function GET(request: Request) {
  await connection();
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { searchParams } = new URL(request.url);
    const fromDate = searchParams.get("from") || "";
    const toDate = searchParams.get("to") || "";
    if (
      (fromDate && !/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) ||
      (toDate && !/^\d{4}-\d{2}-\d{2}$/.test(toDate))
    ) {
      return NextResponse.json(
        { error: "Invalid date range (use YYYY-MM-DD)." },
        { status: 400 },
      );
    }

    const csvContent = await exportStockMovementsCsv(fromDate, toDate);
    const fileName = "stock_movements.csv";
    appendExportLog({
      kind: "stock_movements",
      fileName,
      body: csvContent,
      userId: user.id,
    });
    return new NextResponse(csvContent, {
      headers: {
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Content-Type": "text/csv; charset=utf-8",
      },
    });
  } catch (error) {
    console.error("CSV movements export error:", error);
    return NextResponse.json(
      { error: "Failed to export stock movements CSV" },
      { status: 500 }
    );
  }
}
