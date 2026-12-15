import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { errorResponse, jsonBody, messageResponse } from "@/lib/http";
import { NextResponse } from "next/server";

const schema = z.object({ courseId: z.string().cuid() });

export async function POST(request: Request) {
  try {
    const user = await requireRole("ADMIN");
    if (user instanceof Response) return user;
    const { courseId } = schema.parse(await jsonBody(request));
    const session = await prisma.$transaction(async (transaction) => {
      const course = await transaction.course.findUnique({ where: { id: courseId } });
      if (!course) return null;
      const locked = await transaction.course.updateMany({ where: { id: courseId }, data: { name: course.name } });
      if (!locked.count) return null;
      const active = await transaction.attendanceSession.findFirst({
        where: { courseId, status: "ACTIVE" },
        select: { id: true },
      });
      if (active) throw new SessionConflictError();
      return transaction.attendanceSession.create({ data: { courseId } });
    });
    if (!session) return messageResponse("Course not found", 404);
    return NextResponse.json({ session }, { status: 201 });
  } catch (error) {
    if (error instanceof SessionConflictError) return messageResponse("An attendance session is already active for this course", 409);
    return errorResponse(error);
  }
}

class SessionConflictError extends Error {}
