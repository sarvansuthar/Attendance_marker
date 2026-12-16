import { requireRole } from "@/lib/auth";
import { AttendanceFlowError, completePendingClaim, BROWSER_COOKIE, CLAIM_COOKIE } from "@/lib/attendance";
import { errorResponse, messageResponse } from "@/lib/http";
import { rateLimit, requestAddress } from "@/lib/rate-limit";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  try {
    if (!(await rateLimit(`complete:${requestAddress(request)}`, 120, 60))) {
      return messageResponse("Too many attendance attempts. Try again shortly.", 429);
    }
    const user = await requireRole("STUDENT");
    if (user instanceof Response) return user;
    if (!(await rateLimit(`complete-student:${user.id}`, 10, 60))) return messageResponse("Too many attendance attempts. Try again shortly.", 429);
    const result = await completePendingClaim(user);
    const response = NextResponse.json({
      success: true,
      course: result.course,
      markedAt: result.attendance.markedAt.toISOString(),
    });
    response.cookies.set(CLAIM_COOKIE, "", { path: "/", maxAge: 0 });
    response.cookies.set(BROWSER_COOKIE, "", { path: "/", maxAge: 0 });
    return response;
  } catch (error) {
    if (error instanceof AttendanceFlowError) return messageResponse(error.message, error.status);
    return errorResponse(error);
  }
}
