-- Existing values are retained; administrators continue to require a password in application logic.
ALTER TABLE "User" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "User" ALTER COLUMN "passwordHash" DROP NOT NULL;
ALTER TABLE "Student" ALTER COLUMN "studentNumber" DROP NOT NULL;
