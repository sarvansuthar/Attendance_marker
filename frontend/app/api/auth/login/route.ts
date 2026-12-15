import bcrypt from "bcryptjs";
import { z } from "zod";
import { AttendanceFlowError, bindPendingClaim } from "@/lib/attendance";
import { createSessionToken, isUserRole, setSessionCookie } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { errorResponse, jsonBody, messageResponse } from "@/lib/http";
import { rateLimit, requestAddress } from "@/lib/rate-limit";
import { NextResponse } from "next/server";

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(128),
});

export async function POST(request: Request) {
  try {
    const body = loginSchema.parse(await jsonBody(request));
    const email = body.email.trim().toLowerCase();
    if (!(await rateLimit(`login:${requestAddress(request)}:${email}`, 10, 600))) {
      return messageResponse("Too many login attempts. Try again later.", 429);
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !user.passwordHash || !(await bcrypt.compare(body.password, user.passwordHash))) {
      return messageResponse("Invalid email or password", 401);
    }
    if (!isUserRole(user.role)) return messageResponse("Account role is invalid", 403);
    let attendanceNotice: string | null = null;
    if (user.role === "STUDENT") {
      try {
        await bindPendingClaim({ id: user.id, role: user.role });
      } catch (error) {
        if (!(error instanceof AttendanceFlowError)) throw error;
        attendanceNotice = error.message;
      }
    }
    const token = await createSessionToken({ id: user.id, role: user.role }, user.passwordHash);
    const response = NextResponse.json({
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      attendanceNotice,
    });
    setSessionCookie(response, token);
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
