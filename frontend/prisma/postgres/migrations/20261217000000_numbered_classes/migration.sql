-- Existing attendance sessions become distinct numbered classes within each course.
ALTER TABLE "AttendanceSession" ADD COLUMN "classNumber" INTEGER;
ALTER TABLE "AttendanceSession" ADD COLUMN "generation" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "PendingAttendanceClaim" ADD COLUMN "generation" INTEGER NOT NULL DEFAULT 0;

WITH numbered AS (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "courseId" ORDER BY "startedAt", "id") AS number
  FROM "AttendanceSession"
)
UPDATE "AttendanceSession" AS session
SET "classNumber" = numbered.number
FROM numbered WHERE session."id" = numbered."id";

ALTER TABLE "AttendanceSession" ALTER COLUMN "classNumber" SET NOT NULL;
CREATE UNIQUE INDEX "AttendanceSession_courseId_classNumber_key" ON "AttendanceSession"("courseId", "classNumber");
