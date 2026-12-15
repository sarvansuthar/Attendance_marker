import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { NextResponse } from "next/server";

export async function GET() {
  try {
    const user = await requireRole("ADMIN");
    if (user instanceof Response) return user;
    const [totalStudents, activeSessions, totalCourses, checkinsToday, sessions, recentSessions] = await Promise.all([
      prisma.student.count(),
      prisma.attendanceSession.count({ where: { status: "ACTIVE" } }),
      prisma.course.count(),
      prisma.attendance.groupBy({
        by: ["studentId"],
        where: { markedAt: { gte: startOfToday() } },
      }),
      prisma.attendanceSession.findMany({
        where: { status: "ACTIVE" },
        orderBy: { startedAt: "desc" },
        include: {
          course: { select: { id: true, code: true, name: true, className: true } },
          _count: { select: { records: true } },
        },
      }),
      prisma.attendanceSession.findMany({
        take: 20,
        orderBy: { startedAt: "desc" },
        include: {
          course: { select: { id: true, code: true, name: true, className: true } },
          _count: { select: { records: true } },
        },
      }),
    ]);
    const attendanceToday = checkinsToday.length;
    return NextResponse.json({
      totalStudents,
      activeSessions,
      totalCourses,
      attendanceToday,
      attendanceRateToday: totalStudents ? Math.round((attendanceToday / totalStudents) * 100) : 0,
      sessions,
      recentSessions,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

function startOfToday() {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
}
