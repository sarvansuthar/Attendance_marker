import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { errorResponse, jsonBody, messageResponse } from "@/lib/http";
import { NextResponse } from "next/server";

const schema = z.object({
  code: z.string().trim().min(1).max(30).optional(),
  name: z.string().trim().min(1).max(120).optional(),
  className: z.string().trim().min(1).max(80).optional(),
  studentIds: z.array(z.string().cuid()).max(2000).optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole("ADMIN");
    if (user instanceof Response) return user;
    const { id } = await params;
    const input = schema.parse(await jsonBody(request));
    const existing = await prisma.course.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return messageResponse("Course not found", 404);
    if (input.studentIds) {
      const count = await prisma.student.count({ where: { id: { in: input.studentIds } } });
      if (count !== new Set(input.studentIds).size) return messageResponse("One or more students were not found", 400);
    }
    await prisma.$transaction(async (transaction) => {
      await transaction.course.update({
        where: { id },
        data: {
          ...(input.code ? { code: input.code.toUpperCase() } : {}),
          ...(input.name ? { name: input.name } : {}),
          ...(input.className ? { className: input.className } : {}),
        },
      });
      if (input.studentIds) {
        await transaction.enrollment.deleteMany({ where: { courseId: id } });
        if (input.studentIds.length) {
          await transaction.enrollment.createMany({
            data: [...new Set(input.studentIds)].map((studentId) => ({ courseId: id, studentId })),
          });
        }
      }
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (isUniqueConstraint(error)) return messageResponse("A course with this code and class already exists", 409);
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole("ADMIN");
    if (user instanceof Response) return user;
    const { id } = await params;
    const active = await prisma.attendanceSession.findFirst({ where: { courseId: id, status: "ACTIVE" } });
    if (active) return messageResponse("End active sessions before deleting this course", 409);
    await prisma.course.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2025") {
      return messageResponse("Course not found", 404);
    }
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2003") {
      return messageResponse("Course has attendance history and cannot be deleted", 409);
    }
    return errorResponse(error);
  }
}

function isUniqueConstraint(error: unknown): error is { code: string } {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
