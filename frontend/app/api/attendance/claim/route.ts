import { randomBytes, randomInt } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import { currentUser } from "@/lib/auth";
import { AttendanceFlowError, BROWSER_COOKIE, browserCookieOptions, CLAIM_COOKIE, claimCookieOptions, recordSignedInAttendance } from "@/lib/attendance";
import { prisma } from "@/lib/db";
import { errorResponse, jsonBody, messageResponse } from "@/lib/http";
import { hashSecret, verifyQrToken } from "@/lib/qr";
import { rateLimit, requestAddress } from "@/lib/rate-limit";
import { after, NextResponse } from "next/server";

const schema = z.object({ token: z.string().min(1).max(1024) });

export async function POST(request: Request) {
  try {
    const scannedAt = new Date();
    if (!(await rateLimit(`claim:${requestAddress(request)}`, 120, 60))) {
      return messageResponse("Too many attendance scans. Try again shortly.", 429);
    }
    const { token } = schema.parse(await jsonBody(request));
    const tokenData = verifyQrToken(token, scannedAt.getTime());
    if (!tokenData) return messageResponse("QR code is invalid or expired", 410);

    if (tokenData.issuedAt > scannedAt.getTime()) return messageResponse("QR code is invalid or expired", 410);

    const authUser = await currentUser();
    if (authUser?.role === "ADMIN") return messageResponse("Student account required to check in", 403);
    if (authUser) {
      if (!(await rateLimit(`claim-student:${authUser.id}`, 10, 60))) return messageResponse("Too many attendance scans. Try again shortly.", 429);
      const result = await recordSignedInAttendance(authUser, tokenData.sessionId, tokenData.generation);
      scheduleCleanup();
      return NextResponse.json({ recorded: true, course: result.course, markedAt: result.attendance.markedAt.toISOString() });
    }

    const session = await prisma.attendanceSession.findUnique({ where: { id: tokenData.sessionId } });
    if (!session || session.status !== "ACTIVE" || session.generation !== tokenData.generation) return messageResponse("QR code is invalid, expired, or its session has ended", 410);

    const qrToken = await prisma.qRToken.upsert({
      where: { sessionId_slot: { sessionId: session.id, slot: tokenData.slot } },
      create: {
        sessionId: session.id,
        slot: tokenData.slot,
        tokenHash: hashSecret(token),
        issuedAt: new Date(tokenData.issuedAt),
        expiresAt: new Date(tokenData.expiresAt),
      },
      update: { tokenHash: hashSecret(token) },
    });
    const cookieStore = await cookies();
    const existingBrowser = cookieStore.get(BROWSER_COOKIE)?.value;
    const browserSecret = existingBrowser ?? randomBytes(32).toString("base64url");
    const claimSecret = randomBytes(32).toString("base64url");
    await prisma.pendingAttendanceClaim.create({
      data: {
        tokenHash: hashSecret(claimSecret),
        sessionId: session.id,
        generation: tokenData.generation,
        qrTokenId: qrToken.id,
        browserHash: hashSecret(browserSecret),
        expiresAt: new Date(Date.now() + 120_000),
      },
    });

    const response = NextResponse.json({
      requiresLogin: !authUser,
      redirectTo: authUser ? null : "/login?next=%2Fattendance%2Fscan%2Fcomplete",
    });
    response.cookies.set(BROWSER_COOKIE, browserSecret, browserCookieOptions());
    response.cookies.set(CLAIM_COOKIE, claimSecret, claimCookieOptions());
    scheduleCleanup();
    return response;
  } catch (error) {
    if (error instanceof AttendanceFlowError) return messageResponse(error.message, error.status);
    return errorResponse(error);
  }
}

function scheduleCleanup() {
  // Cleanup is best-effort and must not delay or fail a valid attendance scan.
  if (randomInt(64) !== 0) return;
  try { after(async () => {
    try {
      const now = new Date();
      await prisma.pendingAttendanceClaim.deleteMany({ where: { expiresAt: { lte: now } } });
      await prisma.qRToken.deleteMany({ where: { expiresAt: { lte: now }, claims: { none: {} } } });
      await prisma.rateLimitBucket.deleteMany({ where: { windowStartedAt: { lt: new Date(now.getTime() - 86_400_000) } } });
    } catch (error) {
      console.error("Attendance cleanup failed", error);
    }
  }); } catch (error) {
    console.error("Could not schedule attendance cleanup", error);
  }
}
