import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { errorResponse, jsonBody, messageResponse } from "@/lib/http";
import { NextResponse } from "next/server";

const updateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  email: z.string().trim().email().max(254).optional(),
  studentNumber: z.string().trim().min(1).max(40).optional(),
  department: z.string().trim().max(120).nullable().optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole("ADMIN");
    if (user instanceof Response) return user;
    const { id } = await params;
    const input = updateSchema.parse(await jsonBody(request));
    const student = await prisma.student.findUnique({ where: { id } });
    if (!student) return messageResponse("Student not found", 404);
    const { name, email, ...profile } = input;
    await prisma.$transaction(async (transaction) => {
      await transaction.student.update({ where: { id }, data: profile });
      if (name || email) {
        await transaction.user.update({
          where: { id: student.userId },
          data: {
            ...(name ? { name } : {}),
            ...(email ? { email: email.toLowerCase() } : {}),
          },
        });
      }
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (isUniqueConstraint(error)) return messageResponse("Email or student number is already in use", 409);
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole("ADMIN");
    if (user instanceof Response) return user;
    const { id } = await params;
    const student = await prisma.student.findUnique({ where: { id }, select: { userId: true } });
    if (!student) return messageResponse("Student not found", 404);
    await prisma.user.delete({ where: { id: student.userId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}

function isUniqueConstraint(error: unknown): error is { code: string } {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
