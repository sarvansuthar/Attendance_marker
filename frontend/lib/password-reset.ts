import { createHmac, randomInt } from "node:crypto";
import nodemailer from "nodemailer";

export function resetConfig() {
  const secret = process.env.RESET_OTP_SECRET;
  if (!secret || secret.length < 32) throw new Error("Password reset email is not configured");
  const provider = process.env.RESET_EMAIL_PROVIDER ?? "resend";
  if (provider === "gmail") {
    const user = process.env.GMAIL_USER?.trim();
    const password = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, "");
    if (!user || !password) throw new Error("Password reset email is not configured");
    return { secret, provider, user, password } as const;
  }
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESET_EMAIL_FROM;
  if (provider !== "resend" || !apiKey || !from) throw new Error("Password reset email is not configured");
  return { secret, provider, apiKey, from } as const;
}

export function resetCodeHash(email: string, code: string) {
  return createHmac("sha256", resetConfig().secret).update(`${email}\0${code}`).digest("hex");
}

export function newResetCode() {
  return randomInt(0, 100_000_000).toString().padStart(8, "0");
}

export async function sendResetCode(email: string, code: string) {
  const config = resetConfig();
  const subject = "Your campus password reset code";
  const text = `Your password reset code is ${code}. It expires in 10 minutes. If you did not request it, ignore this email.`;
  if (config.provider === "gmail") {
    const transport = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: config.user, pass: config.password }, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 });
    await transport.sendMail({ from: config.user, to: email, subject, text });
    return;
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: config.from, to: [email], subject, text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Password reset delivery failed (${response.status})`);
}
