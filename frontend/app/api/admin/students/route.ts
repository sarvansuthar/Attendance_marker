import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { initialStudentPasswordHash } from "@/lib/student-password";
import { errorResponse, jsonBody, messageResponse } from "@/lib/http";
import { NextResponse } from "next/server";

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
});

export async function GET() {
  try {
    const user = await requireRole("ADMIN");
    if (user instanceof Response) return user;
    const students = await prisma.student.findMany({
      orderBy: { studentNumber: "asc" },
      include: {
        user: { select: { id: true, name: true, email: true, createdAt: true } },
        enrollments: { include: { course: { select: { id: true, code: true, name: true, className: true } } } },
      },
    });
    return NextResponse.json({ students });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("ADMIN");
    if (user instanceof Response) return user;
    const input = createSchema.parse(await jsonBody(request));
    const student = await prisma.student.create({
      data: {
        user: {
          create: {
            name: input.name,
            email: input.email.toLowerCase(),
            passwordHash: await initialStudentPasswordHash(),
            role: "STUDENT",
          },
        },
      },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    return NextResponse.json({ student }, { status: 201 });
  } catch (error) {
    if (isUniqueConstraint(error)) return messageResponse("Email or student number is already in use", 409);
    return errorResponse(error);
  }
}

function isUniqueConstraint(error: unknown): error is { code: string } {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
