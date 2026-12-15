import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { hashSecret } from "@/lib/qr";
import type { AuthUser } from "@/lib/auth";

const CLAIM_COOKIE = "pending_attendance";
const BROWSER_COOKIE = "attendance_browser";
const CLAIM_TTL_SECONDS = 120;

export class AttendanceFlowError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function bindPendingClaim(user: AuthUser) {
  if (user.role !== "STUDENT") throw new AttendanceFlowError("Student account required", 403);
  const cookieStore = await cookies();
  const claimSecret = cookieStore.get(CLAIM_COOKIE)?.value;
  const browserSecret = cookieStore.get(BROWSER_COOKIE)?.value;
  if (!claimSecret || !browserSecret) return false;

  const now = new Date();
  const student = await prisma.student.findUnique({ where: { userId: user.id } });
  if (!student) throw new AttendanceFlowError("Student profile not found", 403);

  const claim = await prisma.pendingAttendanceClaim.findUnique({
    where: { tokenHash: hashSecret(claimSecret) },
    include: { session: { include: { course: true } } },
  });
  if (!claim || claim.expiresAt <= now) throw new AttendanceFlowError("Pending attendance claim expired", 410);
  if (claim.completedAt) throw new AttendanceFlowError("This attendance claim has already been used", 409);
  if (claim.browserHash !== hashSecret(browserSecret)) throw new AttendanceFlowError("Attendance claim belongs to a different browser", 403);
  if (claim.studentId && claim.studentId !== student.id) throw new AttendanceFlowError("Attendance claim is bound to another student", 403);
  if (claim.session.status !== "ACTIVE") throw new AttendanceFlowError("Attendance session has ended", 409);

  await prisma.$transaction(async (transaction) => {
    const activeSession = await transaction.attendanceSession.updateMany({
      where: { id: claim.sessionId, status: "ACTIVE" },
      data: { status: "ACTIVE" },
    });
    if (activeSession.count !== 1) throw new AttendanceFlowError("Attendance session has ended", 409);

    const reserved = await transaction.pendingAttendanceClaim.updateMany({
      where: {
        id: claim.id,
        tokenHash: hashSecret(claimSecret),
        browserHash: hashSecret(browserSecret),
        expiresAt: { gt: now },
        completedAt: null,
        OR: [{ studentId: null }, { studentId: student.id }],
      },
      data: { studentId: student.id },
    });
    if (reserved.count !== 1) throw new AttendanceFlowError("Attendance claim is no longer available", 409);
  });
  return true;
}

export async function completePendingClaim(user: AuthUser) {
  await bindPendingClaim(user);
  const cookieStore = await cookies();
  const claimSecret = cookieStore.get(CLAIM_COOKIE)?.value;
  const browserSecret = cookieStore.get(BROWSER_COOKIE)?.value;
  if (!claimSecret || !browserSecret) throw new AttendanceFlowError("No pending attendance scan was found", 404);
  const student = await prisma.student.findUnique({ where: { userId: user.id } });
  if (!student) throw new AttendanceFlowError("Student profile not found", 403);
  const now = new Date();
  const claim = await prisma.pendingAttendanceClaim.findUnique({
    where: { tokenHash: hashSecret(claimSecret) },
    include: { session: { include: { course: true } } },
  });
  if (!claim || claim.expiresAt <= now) throw new AttendanceFlowError("Pending attendance claim expired", 410);
  if (claim.completedAt) throw new AttendanceFlowError("This attendance claim has already been used", 409);
  if (claim.browserHash !== hashSecret(browserSecret)) throw new AttendanceFlowError("Attendance claim belongs to a different browser", 403);
  if (claim.studentId !== student.id) throw new AttendanceFlowError("Attendance claim is bound to another student", 403);
  if (claim.session.status !== "ACTIVE") throw new AttendanceFlowError("Attendance session has ended", 409);

  const enrolled = await prisma.enrollment.findUnique({
    where: { studentId_courseId: { studentId: student.id, courseId: claim.session.courseId } },
  });
  if (!enrolled) throw new AttendanceFlowError("You are not enrolled in this course", 403);

  try {
    const attendance = await prisma.$transaction(async (transaction) => {
      const activeSession = await transaction.attendanceSession.updateMany({
        where: { id: claim.sessionId, status: "ACTIVE" },
        data: { status: "ACTIVE" },
      });
      if (activeSession.count !== 1) throw new AttendanceFlowError("Attendance session has ended", 409);

      const claimStillAvailable = await transaction.pendingAttendanceClaim.updateMany({
        where: {
          id: claim.id,
          tokenHash: hashSecret(claimSecret),
          browserHash: hashSecret(browserSecret),
          studentId: student.id,
          expiresAt: { gt: now },
          completedAt: null,
        },
        data: { completedAt: now },
      });
      if (claimStillAvailable.count !== 1) throw new AttendanceFlowError("Attendance claim is no longer available", 409);

      const stillEnrolled = await transaction.enrollment.findUnique({
        where: { studentId_courseId: { studentId: student.id, courseId: claim.session.courseId } },
      });
      if (!stillEnrolled) throw new AttendanceFlowError("You are not enrolled in this course", 403);

      const created = await transaction.attendance.create({
        data: { sessionId: claim.sessionId, studentId: student.id },
      });
      return created;
    });
    return { attendance, course: claim.session.course };
  } catch (error) {
    if (error instanceof AttendanceFlowError) throw error;
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      throw new AttendanceFlowError("Attendance has already been recorded", 409);
    }
    throw error;
  }
}

export function claimCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: CLAIM_TTL_SECONDS,
  };
}

export function browserCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: CLAIM_TTL_SECONDS,
  };
}

export { BROWSER_COOKIE, CLAIM_COOKIE, CLAIM_TTL_SECONDS };
