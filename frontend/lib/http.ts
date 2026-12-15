import { NextResponse } from "next/server";
import { ZodError } from "zod";

export class InvalidJsonError extends Error {}

export async function jsonBody(request: Request) {
  try {
    return await request.json();
  } catch {
    throw new InvalidJsonError("Malformed JSON body");
  }
}

export function errorResponse(error: unknown) {
  if (error instanceof InvalidJsonError) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      { error: "Invalid request", details: error.flatten().fieldErrors },
      { status: 400 },
    );
  }
  console.error(error);
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}

export function messageResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}
