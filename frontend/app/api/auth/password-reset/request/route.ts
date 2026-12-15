import { z } from "zod";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { errorResponse, jsonBody, messageResponse } from "@/lib/http";
import { hashSecret } from "@/lib/qr";
import { newResetCode, resetCodeHash, resetConfig, sendResetCode } from "@/lib/password-reset";
import { rateLimit, requestAddress } from "@/lib/rate-limit";

const schema = z.object({ email: z.string().trim().email().max(254) });

export async function POST(request: Request) {
  try {
    const { email: rawEmail } = schema.parse(await jsonBody(request));
    const email = rawEmail.toLowerCase();
    try { resetConfig(); } catch { return messageResponse("Password reset is temporarily unavailable", 503); }
    if (!(await rateLimit(`reset-request-ip:${requestAddress(request)}`, 20, 3600)) ||
        !(await rateLimit(`reset-request-email:${hashSecret(email)}`, 3, 3600))) {
      return messageResponse("Too many reset requests. Try again later.", 429);
    }
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } });
    if (user?.role === "STUDENT") {
      const code = newResetCode();
      const codeHash = resetCodeHash(email, code);
      const expiresAt = new Date(Date.now() + 10 * 60_000);
      await prisma.passwordReset.upsert({ where: { userId: user.id }, create: { userId: user.id, codeHash, expiresAt }, update: { codeHash, expiresAt } });
      try { await sendResetCode(email, code); }
      catch (error) {
        await prisma.passwordReset.deleteMany({ where: { userId: user.id, codeHash } });
        console.error("Password reset email could not be delivered", error);
      }
    }
    return NextResponse.json({ message: "If this student account exists, a code will be sent to its email." });
  } catch (error) { return errorResponse(error); }
}
