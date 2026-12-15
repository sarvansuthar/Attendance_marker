import { prisma } from "@/lib/db";

export async function rateLimit(key: string, limit: number, windowSeconds: number) {
  const now = new Date();
  const rows = process.env.DATABASE_URL?.startsWith("postgres")
    ? await prisma.$queryRaw<Array<{ count: number }>>`
        INSERT INTO "RateLimitBucket" ("key", "windowStartedAt", "count")
        VALUES (${key}, ${now}, 1)
        ON CONFLICT ("key") DO UPDATE SET
          "count" = CASE
            WHEN "RateLimitBucket"."windowStartedAt" <= CURRENT_TIMESTAMP - (${windowSeconds} * INTERVAL '1 second')
            THEN 1 ELSE "RateLimitBucket"."count" + 1
          END,
          "windowStartedAt" = CASE
            WHEN "RateLimitBucket"."windowStartedAt" <= CURRENT_TIMESTAMP - (${windowSeconds} * INTERVAL '1 second')
            THEN CURRENT_TIMESTAMP ELSE "RateLimitBucket"."windowStartedAt"
          END
        RETURNING "count"
      `
    : await prisma.$queryRaw<Array<{ count: number }>>`
        INSERT INTO "RateLimitBucket" ("key", "windowStartedAt", "count")
        VALUES (${key}, ${now}, 1)
        ON CONFLICT ("key") DO UPDATE SET
          "count" = CASE
            WHEN julianday("RateLimitBucket"."windowStartedAt") <= julianday(${now}) - (${windowSeconds} / 86400.0)
            THEN 1 ELSE "RateLimitBucket"."count" + 1
          END,
          "windowStartedAt" = CASE
            WHEN julianday("RateLimitBucket"."windowStartedAt") <= julianday(${now}) - (${windowSeconds} / 86400.0)
            THEN ${now} ELSE "RateLimitBucket"."windowStartedAt"
          END
        RETURNING "count"
      `;
  return rows[0].count <= limit;
}

export function requestAddress(request: Request) {
  return request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}
