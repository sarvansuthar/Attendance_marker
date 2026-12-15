import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { errorResponse, jsonBody, messageResponse } from "@/lib/http";
import { NextResponse } from "next/server";

const schema = z.object({
  code: z.string().trim().min(1).max(30),
  name: z.string().trim().min(1).max(120),
  className: z.string().trim().min(1).max(80),
  studentIds: z.array(z.string().cuid()).max(2000).optional().default([]),
});

export async function GET() {
  try {
    const user = await requireRole("ADMIN");
    if (user instanceof Response) return user;
    const courses = await prisma.course.findMany({
      orderBy: [{ code: "asc" }, { className: "asc" }],
      include: {
        _count: { select: { enrollments: true, sessions: true } },
        sessions: { where: { status: "ACTIVE" }, select: { id: true, startedAt: true } },
      },
    });
    return NextResponse.json({ courses });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("ADMIN");
    if (user instanceof Response) return user;
    const input = schema.parse(await jsonBody(request));
    if (input.studentIds.length) {
      const count = await prisma.student.count({ where: { id: { in: input.studentIds } } });
      if (count !== new Set(input.studentIds).size) return messageResponse("One or more students were not found", 400);
    }
    const course = await prisma.course.create({
      data: {
        code: input.code.toUpperCase(),
        name: input.name,
        className: input.className,
        enrollments: { create: input.studentIds.map((studentId) => ({ studentId })) },
      },
    });
    return NextResponse.json({ course }, { status: 201 });
  } catch (error) {
    if (isUniqueConstraint(error)) return messageResponse("A course with this code and class already exists", 409);
    return errorResponse(error);
  }
}

function isUniqueConstraint(error: unknown): error is { code: string } {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
