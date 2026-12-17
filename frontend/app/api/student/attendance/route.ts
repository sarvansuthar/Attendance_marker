import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { NextResponse } from "next/server";

export async function GET() {
  try {
    const user = await requireRole("STUDENT");
    if (user instanceof Response) return user;
    const student = await prisma.student.findUnique({
      where: { userId: user.id },
      include: {
        user: { select: { name: true, email: true } },
        enrollments: {
          include: {
            course: {
              include: {
                sessions: { where: { status: { not: "PLANNED" } }, select: { id: true, startedAt: true } },
              },
            },
          },
        },
        attendances: {
          orderBy: { markedAt: "desc" },
          include: { session: { include: { course: { select: { code: true, name: true, className: true } } } } },
        },
      },
    });
    if (!student) return NextResponse.json({ error: "Student profile not found" }, { status: 404 });

    const attendedByCourse = new Map<string, number>();
    for (const attendance of student.attendances) {
      const courseId = attendance.session.courseId;
      attendedByCourse.set(courseId, (attendedByCourse.get(courseId) ?? 0) + 1);
    }
    const courses = student.enrollments.map(({ course }) => {
      const totalSessions = course.sessions.length;
      const attended = attendedByCourse.get(course.id) ?? 0;
      return {
        id: course.id,
        code: course.code,
        name: course.name,
        className: course.className,
        attended,
        totalSessions,
        percentage: totalSessions ? Math.round((attended / totalSessions) * 100) : 0,
      };
    });
    const totalAttended = courses.reduce((sum, course) => sum + course.attended, 0);
    const totalSessions = courses.reduce((sum, course) => sum + course.totalSessions, 0);
    return NextResponse.json({
      student: {
        name: student.user.name,
        email: student.user.email,
        studentNumber: student.studentNumber,
        department: student.department,
      },
      overall: {
        attended: totalAttended,
        totalSessions,
        percentage: totalSessions ? Math.round((totalAttended / totalSessions) * 100) : 0,
      },
      courses,
      history: student.attendances.map((record) => ({
        id: record.id,
        markedAt: record.markedAt,
        classNumber: record.session.classNumber,
        course: record.session.course,
      })),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
