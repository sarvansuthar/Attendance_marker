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

// Shared locks allow students to check in concurrently while session closure and
// enrollment removal wait until any in-flight attendance transaction completes.
export async function recordSignedInAttendance(user: AuthUser, sessionId: string, generation: number) {
  if (user.role !== "STUDENT") throw new AttendanceFlowError("Student account required", 403);
  try {
    return await prisma.$transaction(async (transaction) => {
      const rows = await transaction.$queryRaw<Array<{
        studentId: string;
        courseCode: string;
        courseName: string;
        className: string;
      }>>`
        SELECT st."id" AS "studentId", c."code" AS "courseCode",
               c."name" AS "courseName", c."className" AS "className"
        FROM "AttendanceSession" AS s
        JOIN "Course" AS c ON c."id" = s."courseId"
        JOIN "Enrollment" AS e ON e."courseId" = s."courseId"
        JOIN "Student" AS st ON st."id" = e."studentId"
        WHERE s."id" = ${sessionId} AND s."status" = 'ACTIVE' AND s."generation" = ${generation} AND st."userId" = ${user.id}
        FOR SHARE OF s, e
      `;
      const row = rows[0];
      if (!row) throw new AttendanceFlowError("The session has ended or you are not enrolled in this course", 403);
      const attendance = await transaction.attendance.create({ data: { sessionId, studentId: row.studentId } });
      return {
        attendance,
        course: { code: row.courseCode, name: row.courseName, className: row.className },
      };
    });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      throw new AttendanceFlowError("Attendance has already been recorded", 409);
    }
    throw error;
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
    const activeSession = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "AttendanceSession"
      WHERE "id" = ${claim.sessionId} AND "status" = 'ACTIVE' AND "generation" = ${claim.generation}
      FOR SHARE
    `;
    if (activeSession.length !== 1) throw new AttendanceFlowError("Attendance session has ended", 409);

    const reserved = await transaction.pendingAttendanceClaim.updateMany({
      where: {
        id: claim.id,
        tokenHash: hashSecret(claimSecret),
        browserHash: hashSecret(browserSecret),
        expiresAt: { gt: new Date() },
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
  if (user.role !== "STUDENT") throw new AttendanceFlowError("Student account required", 403);
  const cookieStore = await cookies();
  const claimSecret = cookieStore.get(CLAIM_COOKIE)?.value;
  const browserSecret = cookieStore.get(BROWSER_COOKIE)?.value;
  if (!claimSecret || !browserSecret) throw new AttendanceFlowError("No pending attendance scan was found", 404);
  const now = new Date();
  const [student, claim] = await Promise.all([
    prisma.student.findUnique({ where: { userId: user.id } }),
    prisma.pendingAttendanceClaim.findUnique({
      where: { tokenHash: hashSecret(claimSecret) },
      include: { session: { include: { course: true } } },
    }),
  ]);
  if (!student) throw new AttendanceFlowError("Student profile not found", 403);
  if (!claim || claim.expiresAt <= now) throw new AttendanceFlowError("Pending attendance claim expired", 410);
  if (claim.completedAt) throw new AttendanceFlowError("This attendance claim has already been used", 409);
  if (claim.browserHash !== hashSecret(browserSecret)) throw new AttendanceFlowError("Attendance claim belongs to a different browser", 403);
  if (claim.studentId && claim.studentId !== student.id) throw new AttendanceFlowError("Attendance claim is bound to another student", 403);
  if (claim.session.status !== "ACTIVE") throw new AttendanceFlowError("Attendance session has ended", 409);

  try {
    const attendance = await prisma.$transaction(async (transaction) => {
      const allowed = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT s."id" FROM "AttendanceSession" AS s
        JOIN "Enrollment" AS e ON e."courseId" = s."courseId"
        WHERE s."id" = ${claim.sessionId} AND s."status" = 'ACTIVE' AND s."generation" = ${claim.generation} AND e."studentId" = ${student.id}
        FOR SHARE OF s, e
      `;
      if (allowed.length !== 1) throw new AttendanceFlowError("The session has ended or you are not enrolled in this course", 403);

      const claimStillAvailable = await transaction.pendingAttendanceClaim.updateMany({
        where: {
          id: claim.id,
          tokenHash: hashSecret(claimSecret),
          browserHash: hashSecret(browserSecret),
          OR: [{ studentId: null }, { studentId: student.id }],
          expiresAt: { gt: new Date() },
          completedAt: null,
        },
        data: { studentId: student.id, completedAt: new Date() },
      });
      if (claimStillAvailable.count !== 1) throw new AttendanceFlowError("Attendance claim is no longer available", 409);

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
