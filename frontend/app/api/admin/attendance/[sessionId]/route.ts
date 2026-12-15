import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { errorResponse, messageResponse } from "@/lib/http";
import { NextResponse } from "next/server";

export async function GET(_request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const user = await requireRole("ADMIN");
    if (user instanceof Response) return user;
    const { sessionId } = await params;
    const session = await prisma.attendanceSession.findUnique({
      where: { id: sessionId },
      include: {
        course: true,
        records: {
          orderBy: { markedAt: "desc" },
          include: { student: { include: { user: { select: { name: true, email: true } } } } },
        },
      },
    });
    if (!session) return messageResponse("Attendance session not found", 404);
    return NextResponse.json({
      session: {
        id: session.id,
        status: session.status,
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        course: session.course,
      },
      records: session.records.map((record) => ({
        id: record.id,
        studentNumber: record.student.studentNumber,
        name: record.student.user.name,
        email: record.student.user.email,
        markedAt: record.markedAt,
      })),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
