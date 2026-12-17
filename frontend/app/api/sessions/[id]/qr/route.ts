import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { errorResponse, messageResponse } from "@/lib/http";
import { QR_TTL_MS, tokenForSlot } from "@/lib/qr";
import { rateLimit, requestAddress } from "@/lib/rate-limit";
import { NextResponse } from "next/server";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole("ADMIN");
    if (user instanceof Response) return user;
    if (!(await rateLimit(`qr:${requestAddress(request)}:${user.id}`, 60, 60))) {
      return messageResponse("Too many QR refresh requests", 429);
    }
    const { id } = await params;
    const session = await prisma.attendanceSession.findUnique({
      where: { id },
      include: { course: { select: { code: true, name: true, className: true } } },
    });
    if (!session || session.status !== "ACTIVE") return messageResponse("Active session not found", 404);

    const now = Date.now();
    const slot = Math.floor(now / QR_TTL_MS);
    const { token, issuedAt, expiresAt } = tokenForSlot(session.id, slot, session.generation);
    const baseUrl = process.env.APP_URL;
    if (!baseUrl) throw new Error("APP_URL must be configured");
    const scanUrl = new URL("/attendance/scan", baseUrl);
    scanUrl.searchParams.set("token", token);
    return NextResponse.json(
      { url: scanUrl.toString(), expiresAt: expiresAt.toISOString(), intervalMs: QR_TTL_MS, course: session.course },
      { headers: { "Cache-Control": "no-store, private" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
