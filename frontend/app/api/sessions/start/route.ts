import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { errorResponse, jsonBody, messageResponse } from "@/lib/http";
import { NextResponse } from "next/server";

const schema = z.object({ sessionId: z.string().cuid() });

export async function POST(request: Request) {
  try {
    const user = await requireRole("ADMIN");
    if (user instanceof Response) return user;
    const { sessionId } = schema.parse(await jsonBody(request));
    const session = await prisma.$transaction(async (transaction) => {
      const target = await transaction.attendanceSession.findUnique({ where: { id: sessionId } });
      if (!target) return null;
      const courseId = target.courseId;
      const locked = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Course" WHERE "id" = ${courseId} FOR UPDATE
      `;
      if (!locked.length) return null;
      const active = await transaction.attendanceSession.findFirst({
        where: { courseId, status: "ACTIVE" },
        select: { id: true },
      });
      if (active) throw new SessionConflictError();
      const current = await transaction.attendanceSession.findUnique({ where: { id: sessionId } });
      if (!current) return null;
      if (current.status !== "PLANNED" && current.status !== "ENDED") throw new SessionConflictError();
      return transaction.attendanceSession.update({
        where: { id: sessionId },
        data: {
          status: "ACTIVE",
          endedAt: null,
          generation: { increment: 1 },
          ...(current.status === "PLANNED" ? { startedAt: new Date() } : {}),
        },
      });
    });
    if (!session) return messageResponse("Course not found", 404);
    return NextResponse.json({ session }, { status: 201 });
  } catch (error) {
    if (error instanceof SessionConflictError) return messageResponse("An attendance session is already active for this course", 409);
    return errorResponse(error);
  }
}

class SessionConflictError extends Error {}
