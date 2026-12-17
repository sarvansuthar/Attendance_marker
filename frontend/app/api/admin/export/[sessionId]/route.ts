import ExcelJS from "exceljs";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { errorResponse, messageResponse } from "@/lib/http";

export async function GET(request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const user = await requireRole("ADMIN");
    if (user instanceof Response) return user;
    const { sessionId } = await params;
    const format = new URL(request.url).searchParams.get("format") ?? "csv";
    if (format !== "csv" && format !== "xlsx") return messageResponse("Format must be csv or xlsx", 400);
    const session = await prisma.attendanceSession.findUnique({
      where: { id: sessionId },
      include: {
        course: true,
        records: {
          orderBy: { markedAt: "asc" },
          include: { student: { include: { user: { select: { name: true, email: true } } } } },
        },
      },
    });
    if (!session) return messageResponse("Attendance session not found", 404);
    const fileBase = `attendance-${safeFilename(session.course.code)}-class-${session.classNumber}-${session.id}`;
    const rows = [
      ["Student Number", "Name", "Email", "Course", "Section", "Class Number", "Marked At"],
      ...session.records.map((record) => [
        record.student.studentNumber ?? "",
        record.student.user.name ?? "",
        record.student.user.email,
        `${session.course.code} - ${session.course.name}`,
        session.course.className,
        String(session.classNumber),
        record.markedAt.toISOString(),
      ]),
    ];

    if (format === "csv") {
      const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
      return new Response(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${fileBase}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Attendance");
    sheet.addRows(rows);
    sheet.getRow(1).font = { bold: true };
    sheet.columns = [
      { width: 20 },
      { width: 28 },
      { width: 34 },
      { width: 32 },
      { width: 20 },
      { width: 15 },
      { width: 28 },
    ];
    const bytes = Buffer.from(await workbook.xlsx.writeBuffer());
    return new Response(bytes, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileBase}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

function csvCell(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

function safeFilename(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_");
}
