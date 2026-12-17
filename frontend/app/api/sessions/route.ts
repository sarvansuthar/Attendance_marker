import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { errorResponse, jsonBody, messageResponse } from "@/lib/http";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  try {
    const user = await requireRole("ADMIN");
    if (user instanceof Response) return user;
    const courseId = z.string().cuid().parse(new URL(request.url).searchParams.get("courseId"));
    const sessions = await prisma.attendanceSession.findMany({
      where: { courseId },
      orderBy: { classNumber: "desc" },
      include: { _count: { select: { records: true } } },
    });
    return NextResponse.json({ sessions });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("ADMIN");
    if (user instanceof Response) return user;
    const { courseId } = z.object({ courseId: z.string().cuid() }).parse(await jsonBody(request));
    const session = await prisma.$transaction(async (transaction) => {
      // Serialize number allocation and starting attendance for this course.
      const courses = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Course" WHERE "id" = ${courseId} FOR UPDATE
      `;
      if (!courses.length) return null;
      const previous = await transaction.attendanceSession.aggregate({
        where: { courseId },
        _max: { classNumber: true },
      });
      return transaction.attendanceSession.create({
        data: { courseId, classNumber: (previous._max.classNumber ?? 0) + 1, status: "PLANNED" },
      });
    });
    if (!session) return messageResponse("Course not found", 404);
    return NextResponse.json({ session }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
