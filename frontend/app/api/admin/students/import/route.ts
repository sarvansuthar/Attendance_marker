import { parse } from "csv-parse/sync";
import ExcelJS from "exceljs";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { initialStudentPasswordHash } from "@/lib/student-password";
import { errorResponse, messageResponse } from "@/lib/http";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  try {
    const user = await requireRole("ADMIN");
    if (user instanceof Response) return user;
    const file = (await request.formData()).get("file");
    if (!(file instanceof File) || !file.size || file.size > 1_000_000) return messageResponse("Choose a CSV or XLSX file up to 1 MB", 400);
    let rows: unknown[][];
    if (file.name.toLowerCase().endsWith(".csv")) {
      rows = parse(await file.text(), { skip_empty_lines: true, trim: true, bom: true });
    } else if (file.name.toLowerCase().endsWith(".xlsx")) {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(Buffer.from(await file.arrayBuffer()) as never);
      const sheet = workbook.worksheets[0];
      if (!sheet || sheet.rowCount > 501 || sheet.columnCount > 100) return messageResponse("Import at most 500 rows", 400);
      rows = [];
      sheet.eachRow({ includeEmpty: false }, (row) => { rows.push(Array.from({ length: sheet.columnCount }, (_, i) => row.getCell(i + 1).text)); });
    } else return messageResponse("Choose a CSV or XLSX file", 400);
    if (rows.length < 2 || rows.length > 501) return messageResponse("Import between 1 and 500 students", 400);
    const column = rows[0].findIndex((value) => ["email", "studentemail"].includes(String(value).trim().toLowerCase()));
    if (column < 0) return messageResponse("The file needs an email or studentEmail header", 400);
    const nameColumn = rows[0].findIndex((value) => ["name", "studentname"].includes(String(value).trim().toLowerCase()));
    if (nameColumn < 0) return messageResponse("The file needs a name or studentName header", 400);
    const results: Array<{ row: number; status: "imported" | "error"; message?: string }> = [];
    for (const [index, row] of rows.slice(1).entries()) {
      const email = z.string().trim().email().max(254).safeParse(row[column]);
      const name = z.string().trim().min(1).max(120).safeParse(row[nameColumn]);
      if (!email.success || !name.success) { results.push({ row: index + 2, status: "error", message: "Invalid name or email" }); continue; }
      try {
        await prisma.student.create({ data: { user: { create: { name: name.data, email: email.data.toLowerCase(), passwordHash: await initialStudentPasswordHash(), role: "STUDENT" } } } });
        results.push({ row: index + 2, status: "imported" });
      } catch (error) {
        if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") results.push({ row: index + 2, status: "error", message: "Email already exists" });
        else throw error;
      }
    }
    return NextResponse.json({ imported: results.filter((r) => r.status === "imported").length, failed: results.filter((r) => r.status === "error").length, results });
  } catch (error) {
    if (error instanceof Error && error.name === "CsvError") return messageResponse("CSV format is invalid", 400);
    return errorResponse(error);
  }
}
