import { currentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { messageResponse } from "@/lib/http";
import { NextResponse } from "next/server";

export async function GET() {
  const user = await currentUser();
  if (!user) return messageResponse("Authentication required", 401);
  const record = await prisma.user.findUnique({
    where: { id: user.id },
    include: { student: { select: { id: true, studentNumber: true, department: true } } },
  });
  if (!record) return messageResponse("Authentication required", 401);
  return NextResponse.json({
    user: {
      id: record.id,
      name: record.name,
      email: record.email,
      role: record.role,
      student: record.student,
    },
  });
}
