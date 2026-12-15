import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";

// The initial password is deliberately unknown; students set their own through recovery.
export async function initialStudentPasswordHash() {
  return bcrypt.hash(randomBytes(32).toString("base64url"), 12);
}
