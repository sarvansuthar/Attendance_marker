import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const QR_TTL_MS = 30_000;

export type VerifiedQrToken = {
  sessionId: string;
  slot: number;
  generation: number;
  issuedAt: number;
  expiresAt: number;
};

function signingSecret() {
  const secret = process.env.QR_SIGNING_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("QR_SIGNING_SECRET must contain at least 32 characters");
  }
  return secret;
}

export function hashSecret(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function tokenForSlot(sessionId: string, slot: number, generation: number) {
  const issuedAt = slot * QR_TTL_MS;
  const expiresAt = issuedAt + QR_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ sessionId, slot, generation, issuedAt, expiresAt })).toString("base64url");
  const signature = createHmac("sha256", signingSecret()).update(payload).digest("base64url");
  return { token: `${payload}.${signature}`, issuedAt: new Date(issuedAt), expiresAt: new Date(expiresAt) };
}

export function verifyQrToken(token: string, now = Date.now()) {
  if (token.length > 1024) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;
  const expected = createHmac("sha256", signingSecret()).update(payload).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const decoded: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!isVerifiedQrToken(decoded)) return null;
    if (decoded.expiresAt !== decoded.issuedAt + QR_TTL_MS || now >= decoded.expiresAt) return null;
    return decoded;
  } catch {
    return null;
  }
}

function isVerifiedQrToken(value: unknown): value is VerifiedQrToken {
  if (typeof value !== "object" || value === null) return false;
  if (!("sessionId" in value) || typeof value.sessionId !== "string") return false;
  if (!("slot" in value) || typeof value.slot !== "number" || !Number.isInteger(value.slot)) return false;
  if (!("generation" in value) || typeof value.generation !== "number" || !Number.isInteger(value.generation) || value.generation < 0) return false;
  if (!("issuedAt" in value) || typeof value.issuedAt !== "number") return false;
  if (!("expiresAt" in value) || typeof value.expiresAt !== "number") return false;
  return true;
}

export { QR_TTL_MS };
