import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { createHmac } from "node:crypto";

const AUTH_COOKIE = "campus_session";
const SESSION_TTL_SECONDS = 150 * 24 * 60 * 60;

function sessionKey() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 characters");
  }
  return new TextEncoder().encode(secret);
}

export type UserRole = "ADMIN" | "STUDENT";
export type AuthUser = { id: string; role: UserRole };

export function isUserRole(role: string): role is UserRole {
  return role === "ADMIN" || role === "STUDENT";
}

function passwordVersion(passwordHash: string) {
  return createHmac("sha256", sessionKey()).update(passwordHash).digest("base64url");
}

export async function createSessionToken(user: AuthUser, passwordHash: string) {
  return new SignJWT({ role: user.role, authMethod: "password", passwordVersion: passwordVersion(passwordHash) })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(sessionKey());
}

export async function currentUser(): Promise<AuthUser | null> {
  const token = (await cookies()).get(AUTH_COOKIE)?.value;
  if (!token) return null;
  const key = sessionKey();
  try {
    const { payload } = await jwtVerify(token, key);
    if (typeof payload.sub !== "string" || (payload.role !== "ADMIN" && payload.role !== "STUDENT")) {
      return null;
    }
    if (payload.role === "STUDENT" && payload.authMethod !== "password") return null;
    const user = await prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, role: true, passwordHash: true } });
    if (!user) return null;
    if (!user.passwordHash || payload.passwordVersion !== passwordVersion(user.passwordHash)) return null;
    const role = user.role;
    if (!isUserRole(role) || role !== payload.role) return null;
    return { id: user.id, role };
  } catch (error) {
    if (error instanceof Error && (error.name.startsWith("JWT") || error.name.startsWith("JWS"))) return null;
    throw error;
  }
}

export async function requireRole(role: UserRole) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (user.role !== role) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return user;
}

export function setSessionCookie(response: NextResponse, token: string) {
  response.cookies.set(AUTH_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(AUTH_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}
