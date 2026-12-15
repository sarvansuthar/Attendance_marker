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
    const result = await prisma.attendanceSession.updateMany({
      where: { id: sessionId, status: "ACTIVE" },
      data: { status: "ENDED", endedAt: new Date() },
    });
    if (!result.count) return messageResponse("Active attendance session not found", 404);
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}
