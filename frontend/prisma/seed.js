const bcrypt = require("bcryptjs");
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || password.length < 12) {
    throw new Error("Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters before seeding.");
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing && existing.role !== "ADMIN") {
    throw new Error("ADMIN_EMAIL is already assigned to a non-admin account.");
  }
  const passwordHash = await bcrypt.hash(password, 12);
  const user = existing
    ? await prisma.user.update({
        where: { id: existing.id },
        data: { name: "Campus Administrator", passwordHash },
      })
    : await prisma.user.create({
        data: {
          name: "Campus Administrator",
          email,
          passwordHash,
          role: "ADMIN",
          admin: { create: {} },
        },
      });

  if (existing) {
    await prisma.admin.upsert({
      where: { userId: user.id },
      create: { userId: user.id },
      update: {},
    });
  }
  console.log(`Administrator account ready: ${user.email}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
