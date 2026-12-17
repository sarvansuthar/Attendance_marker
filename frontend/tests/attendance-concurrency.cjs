const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const { createRequire } = Module;
const root = path.resolve(__dirname, "..");
const testUrl = process.env.ATTENDANCE_TEST_DATABASE_URL;
let testDatabase;
try { testDatabase = new URL(testUrl); } catch { throw new Error("Set ATTENDANCE_TEST_DATABASE_URL to a disposable local PostgreSQL database"); }
if (!["127.0.0.1", "localhost", "[::1]"].includes(testDatabase.hostname) || !testDatabase.pathname.slice(1).startsWith("campus_attendance_test")) {
  throw new Error("Tests require a local database whose name starts with campus_attendance_test");
}
process.env.DATABASE_URL = testUrl;
process.env.DIRECT_URL = testUrl;
const localRequire = createRequire(path.join(root, "package.json"));
const { PrismaClient } = localRequire("@prisma/client");
const ts = localRequire("typescript");
const prisma = new PrismaClient();
let gate = null;
let cookieValues = {};

const testDb = {
  ...prisma,
  student: prisma.student,
  pendingAttendanceClaim: prisma.pendingAttendanceClaim,
  enrollment: prisma.enrollment,
  $transaction: (handler) => prisma.$transaction((tx) => handler(new Proxy(tx, {
    get(target, name) {
      if (name === "$queryRaw") return async (...args) => {
        const rows = await target.$queryRaw(...args);
        if (gate) { const current = gate; gate = null; current.reached(); await current.wait; }
        return rows;
      };
      return target[name];
    },
  }))),
};
const originalLoad = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === "@/lib/db") return { prisma: testDb };
  if (request === "@/lib/qr") return { hashSecret: value => crypto.createHash("sha256").update(value).digest("hex") };
  if (request === "next/headers") return { cookies: async () => ({ get: key => cookieValues[key] ? { value: cookieValues[key] } : undefined }) };
  return originalLoad.call(this, request, parent, isMain);
};
const source = fs.readFileSync(path.join(root, "lib/attendance.ts"), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
const loaded = new Module(path.join(root, "attendance-test.cjs"), module);
loaded.filename = path.join(root, "attendance-test.cjs");
loaded.paths = module.paths.concat([path.join(root, "node_modules")]);
loaded._compile(compiled, loaded.filename);
const { recordSignedInAttendance, bindPendingClaim, completePendingClaim } = loaded.exports;
const hash = v => crypto.createHash("sha256").update(v).digest("hex");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function pauseAfterSharedLocks() {
  let reached, release;
  const entered = new Promise(resolve => { reached = resolve; });
  const wait = new Promise(resolve => { release = resolve; });
  gate = { reached, wait };
  return { entered, release };
}

async function main() {
  const prefix = `test-${crypto.randomBytes(8).toString("hex")}`;
  const course = await prisma.course.create({data:{code:prefix,name:"Test Course",className:"Test"}});
  try {
  let counter = 0;
  let classNumber = 0;
  async function student(enrolled = true) {
    const n = ++counter;
    const user = await prisma.user.create({data:{email:`${prefix}-${n}@example.invalid`, role:"STUDENT", student:{create:{}}}, include:{student:true}});
    if (enrolled) await prisma.enrollment.create({data:{studentId:user.student.id,courseId:course.id}});
    return {id:user.id, studentId:user.student.id, role:"STUDENT"};
  }
  async function session() { return prisma.attendanceSession.create({data:{courseId:course.id,classNumber:++classNumber}}); }
  const s = await session();
  const a = await student();
  const result = await recordSignedInAttendance(a, s.id, 0);
  assert.equal(result.course.code, prefix);
  await assert.rejects(recordSignedInAttendance(a, s.id, 0), e => e.status === 409);
  await assert.rejects(recordSignedInAttendance(await student(false), s.id, 0), e => e.status === 403);
  await prisma.attendanceSession.update({where:{id:s.id},data:{status:"ENDED",endedAt:new Date()}});
  await prisma.attendanceSession.update({where:{id:s.id},data:{status:"ACTIVE",endedAt:null,generation:{increment:1}}});
  const lateStudent = await student();
  await assert.rejects(recordSignedInAttendance(lateStudent, s.id, 0), e => e.status === 403);
  await assert.rejects(recordSignedInAttendance(a, s.id, 1), e => e.status === 409);
  await recordSignedInAttendance(lateStudent, s.id, 1);
  assert.equal(await prisma.attendance.count({where:{sessionId:s.id}}), 2);
  const closed = await session();
  await prisma.attendanceSession.update({where:{id:closed.id},data:{status:"ENDED"}});
  await assert.rejects(recordSignedInAttendance(await student(), closed.id, 0), e => e.status === 403);

  const concurrent = await session();
  const students = await Promise.all(Array.from({length:20}, () => student()));
  await Promise.all(students.map(u => recordSignedInAttendance(u, concurrent.id, 0)));
  assert.equal(await prisma.attendance.count({where:{sessionId:concurrent.id}}), 20);
  const sameStudent = await student();
  const attempts = await Promise.allSettled([recordSignedInAttendance(sameStudent, concurrent.id, 0), recordSignedInAttendance(sameStudent, concurrent.id, 0)]);
  assert.equal(attempts.filter(a => a.status === "fulfilled").length, 1);
  assert.equal(attempts.filter(a => a.status === "rejected" && a.reason.status === 409).length, 1);

  const closing = await session();
  const closingStudent = await student();
  const pause = pauseAfterSharedLocks();
  const checkin = recordSignedInAttendance(closingStudent, closing.id, 0);
  await pause.entered;
  let endFinished = false;
  const end = prisma.attendanceSession.update({where:{id:closing.id},data:{status:"ENDED"}}).then(() => { endFinished = true; });
  await sleep(150);
  assert.equal(endFinished, false, "session closure must wait for in-flight check-in");
  pause.release();
  await Promise.all([checkin, end]);
  await assert.rejects(recordSignedInAttendance(await student(), closing.id, 0), e => e.status === 403);

  const removal = await session();
  const removedStudent = await student();
  const pauseRemoval = pauseAfterSharedLocks();
  const checkinBeforeRemoval = recordSignedInAttendance(removedStudent, removal.id, 0);
  await pauseRemoval.entered;
  let removalFinished = false;
  const remove = prisma.enrollment.deleteMany({where:{studentId:removedStudent.studentId,courseId:course.id}}).then(() => { removalFinished = true; });
  await sleep(150);
  assert.equal(removalFinished, false, "enrollment removal must wait for in-flight check-in");
  pauseRemoval.release();
  await Promise.all([checkinBeforeRemoval, remove]);
  await assert.rejects(recordSignedInAttendance(removedStudent, await session().then(x=>x.id), 0), e => e.status === 403);

  const pendingSession = await session();
  const pendingStudent = await student();
  const qr = await prisma.qRToken.create({data:{sessionId:pendingSession.id,slot:1234,tokenHash:hash(`${prefix}-qr`),expiresAt:new Date(Date.now()+30000)}});
  const claimSecret = `${prefix}-claim`, browserSecret = `${prefix}-browser`;
  await prisma.pendingAttendanceClaim.create({data:{sessionId:pendingSession.id,qrTokenId:qr.id,tokenHash:hash(claimSecret),browserHash:hash(browserSecret),expiresAt:new Date(Date.now()+120000)}});
  cookieValues = {pending_attendance:claimSecret,attendance_browser:browserSecret};
  await bindPendingClaim(pendingStudent);
  const completed = await completePendingClaim(pendingStudent);
  assert.equal(completed.attendance.studentId, pendingStudent.studentId);
  await assert.rejects(completePendingClaim(pendingStudent), e => e.status === 409);

  const unboundSession = await session();
  const unboundStudent = await student();
  const otherStudent = await student();
  const qr2 = await prisma.qRToken.create({data:{sessionId:unboundSession.id,slot:1235,tokenHash:hash(`${prefix}-qr2`),expiresAt:new Date(Date.now()+30000)}});
  const claim2 = `${prefix}-claim2`, browser2 = `${prefix}-browser2`;
  await prisma.pendingAttendanceClaim.create({data:{sessionId:unboundSession.id,qrTokenId:qr2.id,tokenHash:hash(claim2),browserHash:hash(browser2),expiresAt:new Date(Date.now()+120000)}});
  cookieValues = {pending_attendance:claim2,attendance_browser:"wrong-browser"};
  await assert.rejects(completePendingClaim(unboundStudent), e => e.status === 403);
  cookieValues = {pending_attendance:claim2,attendance_browser:browser2};
  const competing = await Promise.allSettled([completePendingClaim(unboundStudent), completePendingClaim(otherStudent)]);
  assert.equal(competing.filter(x => x.status === "fulfilled").length, 1);
  assert.equal(await prisma.attendance.count({where:{sessionId:unboundSession.id}}), 1);

  const expiredSession = await session();
  const expiredStudent = await student();
  const qr3 = await prisma.qRToken.create({data:{sessionId:expiredSession.id,slot:1236,tokenHash:hash(`${prefix}-qr3`),expiresAt:new Date(Date.now()+30000)}});
  const claim3 = `${prefix}-claim3`, browser3 = `${prefix}-browser3`;
  await prisma.pendingAttendanceClaim.create({data:{sessionId:expiredSession.id,qrTokenId:qr3.id,tokenHash:hash(claim3),browserHash:hash(browser3),expiresAt:new Date(Date.now()-1000)}});
  cookieValues = {pending_attendance:claim3,attendance_browser:browser3};
  await assert.rejects(completePendingClaim(expiredStudent), e => e.status === 410);

  const staleSession = await session();
  const staleStudent = await student();
  const staleQr = await prisma.qRToken.create({data:{sessionId:staleSession.id,slot:1238,tokenHash:hash(`${prefix}-old-qr`),expiresAt:new Date(Date.now()+30000)}});
  const staleClaim = `${prefix}-old-claim`, staleBrowser = `${prefix}-old-browser`;
  await prisma.pendingAttendanceClaim.create({data:{sessionId:staleSession.id,qrTokenId:staleQr.id,tokenHash:hash(staleClaim),browserHash:hash(staleBrowser),expiresAt:new Date(Date.now()+120000)}});
  await prisma.attendanceSession.update({where:{id:staleSession.id},data:{generation:{increment:1}}});
  cookieValues = {pending_attendance:staleClaim,attendance_browser:staleBrowser};
  await assert.rejects(bindPendingClaim(staleStudent), e => e.status === 409);
  await assert.rejects(completePendingClaim(staleStudent), e => e.status === 403);

  const pendingCloseSession = await session();
  const pendingCloseStudent = await student();
  const qr4 = await prisma.qRToken.create({data:{sessionId:pendingCloseSession.id,slot:1237,tokenHash:hash(`${prefix}-qr4`),expiresAt:new Date(Date.now()+30000)}});
  const claim4 = `${prefix}-claim4`, browser4 = `${prefix}-browser4`;
  await prisma.pendingAttendanceClaim.create({data:{sessionId:pendingCloseSession.id,qrTokenId:qr4.id,tokenHash:hash(claim4),browserHash:hash(browser4),expiresAt:new Date(Date.now()+120000)}});
  cookieValues = {pending_attendance:claim4,attendance_browser:browser4};
  const pausePending = pauseAfterSharedLocks();
  const pendingCheckin = completePendingClaim(pendingCloseStudent);
  await pausePending.entered;
  let pendingEndFinished = false;
  const pendingEnd = prisma.attendanceSession.update({where:{id:pendingCloseSession.id},data:{status:"ENDED"}}).then(() => { pendingEndFinished = true; });
  await sleep(150);
  assert.equal(pendingEndFinished, false, "pending-claim check-in must protect against concurrent session closure");
  pausePending.release();
  await Promise.all([pendingCheckin, pendingEnd]);
  console.log("Passed: scans, reopening, stale QR generations and claims, duplicates, 20 concurrent students, closure and enrollment races, competing students, browser binding, and claim expiry");
  } finally {
    await prisma.attendanceSession.deleteMany({where:{courseId:course.id}});
    await prisma.course.deleteMany({where:{id:course.id}});
    await prisma.user.deleteMany({where:{email:{startsWith:`${prefix}-`,endsWith:"@example.invalid"}}});
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
