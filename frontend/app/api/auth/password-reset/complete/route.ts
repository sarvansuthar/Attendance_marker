import bcrypt from "bcryptjs";
import { z } from "zod";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { errorResponse, jsonBody, messageResponse } from "@/lib/http";
import { hashSecret } from "@/lib/qr";
import { resetCodeHash, resetConfig } from "@/lib/password-reset";
import { rateLimit, requestAddress } from "@/lib/rate-limit";

const schema = z.object({ email: z.string().trim().email().max(254), code: z.string().regex(/^\d{8}$/), password: z.string().min(10).max(72) });

export async function POST(request: Request) {
  try {
    const input = schema.parse(await jsonBody(request));
    if (Buffer.byteLength(input.password, "utf8") > 72) return messageResponse("Password must be at most 72 UTF-8 bytes", 400);
    const email = input.email.toLowerCase();
    try { resetConfig(); } catch { return messageResponse("Password reset is temporarily unavailable", 503); }
    if (!(await rateLimit(`reset-verify-ip:${requestAddress(request)}`, 50, 900)) ||
        !(await rateLimit(`reset-verify-email:${hashSecret(email)}`, 5, 900))) {
      return messageResponse("Too many attempts. Try again later.", 429);
    }
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } });
    if (!user || user.role !== "STUDENT") return messageResponse("Code is invalid or expired", 400);
    const codeHash = resetCodeHash(email, input.code);
    const passwordHash = await bcrypt.hash(input.password, 12);
    const changed = await prisma.$transaction(async (tx) => {
      const consumed = await tx.passwordReset.deleteMany({ where: { userId: user.id, codeHash, expiresAt: { gt: new Date() } } });
      if (!consumed.count) return false;
      const updated = await tx.user.updateMany({ where: { id: user.id, email, role: "STUDENT" }, data: { passwordHash } });
      return updated.count === 1;
    });
    if (!changed) return messageResponse("Code is invalid or expired", 400);
    return NextResponse.json({ message: "Password updated. You can now sign in." });
  } catch (error) { return errorResponse(error); }
}
