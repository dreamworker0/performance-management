/**
 * organizations 워크플로 FS → PG 백필 (2026-07-06, Phase B 배포 전 실행)
 *
 * Firestore organizations 전 상태(pending/approved/rejected/deleted) 문서를
 * PostgreSQL Organization으로 백필한다. 이후 정본은 PG이고 FS 문서는 API가
 * 유지하는 미러가 된다(문서는 삭제하지 않는다 — 알림·배치 함수 호환).
 *
 * 사용법:
 *   npx tsx scripts/migrateOrgWorkflowToPg.ts            # dry-run
 *   npx tsx scripts/migrateOrgWorkflowToPg.ts --apply    # 실제 반영
 *
 * 필요 환경:
 *   GOOGLE_APPLICATION_CREDENTIALS — Firebase Admin 서비스 계정 키
 *   DATABASE_URL — 대상 PG (운영 반영 시 운영 URL. 실행 전 반드시 호스트 확인!)
 */
import { PrismaClient, Prisma } from "@prisma/client";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const APPLY = process.argv.includes("--apply");

function toDate(v: unknown): Date | null {
    if (!v) return null;
    if (v instanceof Date) return v;
    if (typeof (v as { toDate?: () => Date }).toDate === "function") return (v as { toDate: () => Date }).toDate();
    const d = new Date(v as string | number);
    return isNaN(d.getTime()) ? null : d;
}

const VALID_STATUS = new Set(["pending", "approved", "rejected", "deleted"]);

async function run() {
    console.log(`=== organizations 워크플로 FS → PG 백필 (${APPLY ? "APPLY" : "DRY-RUN"}) ===\n`);

    const prisma = new PrismaClient();
    try { initializeApp(); } catch { /* 이미 초기화 */ }
    const db = getFirestore();

    const snap = await db.collection("organizations").get();
    console.log(`Firestore organizations 문서: ${snap.size}건\n`);

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const codeConflicts: string[] = [];

    for (const doc of snap.docs) {
        const d = doc.data();
        const status = VALID_STATUS.has(d.status as string) ? (d.status as string) : "approved";

        const workflowFields = {
            status: status as "pending" | "approved" | "rejected" | "deleted",
            inviteCode: (d.inviteCode as string) || null,
            applicantUid: (d.applicantUid as string) || null,
            applicantEmail: (d.applicantEmail as string) || null,
            applicantName: (d.applicantName as string) || null,
            applicantPhone: (d.applicantPhone as string) || null,
            message: (d.message as string) || null,
            representativeName: (d.representativeName as string) || null,
            adminEmail: (d.adminEmail as string) || null,
            approvalLine: (d.approvalLine as Prisma.InputJsonValue) ?? Prisma.JsonNull,
            hideApprovalLine: typeof d.hideApprovalLine === "boolean" ? d.hideApprovalLine : null,
            requireReservationApproval: typeof d.requireReservationApproval === "boolean" ? d.requireReservationApproval : null,
            uniqueNumber: (d.uniqueNumber as string) || null,
            uniqueNumberImageUrl: (d.uniqueNumberImageUrl as string) || null,
            aiVerified: typeof d.aiVerified === "boolean" ? d.aiVerified : null,
            aiVerifyDetail: (d.aiVerifyDetail as Prisma.InputJsonValue) ?? Prisma.JsonNull,
            rejectReason: (d.rejectReason as string) || null,
            approvedAt: toDate(d.approvedAt),
            rejectedAt: toDate(d.rejectedAt),
            deletedAt: toDate(d.deletedAt),
            firstEmployeeRegisteredAt: toDate(d.firstEmployeeRegisteredAt),
            timeToFirstEmployeeDays: typeof d.timeToFirstEmployeeDays === "number" ? d.timeToFirstEmployeeDays : null,
            lat: typeof d.lat === "number" ? d.lat : null,
            lng: typeof d.lng === "number" ? d.lng : null,
        };

        const existing = await prisma.organization.findUnique({ where: { id: doc.id }, select: { id: true } });

        try {
            if (existing) {
                if (APPLY) {
                    await prisma.organization.update({
                        where: { id: doc.id },
                        // 이름·주소·전화는 PG가 이미 정본(Phase 57) — 워크플로 필드만 백필
                        data: workflowFields,
                    });
                }
                updated++;
            } else {
                // PG에 없던 기관(가입자 0명 신청서 등) — 새로 생성
                const name = ((d.name as string) || "이름 미정 기관").slice(0, 100);
                const baseCode = ((d.inviteCode as string) || doc.id.slice(0, 8)).toUpperCase().slice(0, 20);
                if (APPLY) {
                    try {
                        await prisma.organization.create({
                            data: {
                                id: doc.id, name, code: baseCode,
                                address: (d.address as string) || null,
                                phone: (d.phone as string) || null,
                                createdAt: toDate(d.createdAt) ?? new Date(),
                                ...workflowFields,
                            },
                        });
                    } catch (err) {
                        if ((err as { code?: string }).code === "P2002") {
                            const uniqueCode = `${baseCode}-${doc.id.slice(0, 4)}`.toUpperCase().slice(0, 20);
                            codeConflicts.push(`${name}: ${baseCode} → ${uniqueCode}`);
                            await prisma.organization.create({
                                data: {
                                    id: doc.id, name, code: uniqueCode,
                                    address: (d.address as string) || null,
                                    phone: (d.phone as string) || null,
                                    createdAt: toDate(d.createdAt) ?? new Date(),
                                    ...workflowFields,
                                },
                            });
                        } else { throw err; }
                    }
                }
                created++;
            }
        } catch (err) {
            console.error(`  실패: ${doc.id} (${d.name ?? "?"}) —`, (err as Error).message);
            skipped++;
        }
    }

    console.log(`\n생성 ${created}건 · 갱신 ${updated}건 · 실패 ${skipped}건`);
    if (codeConflicts.length) console.log(`code 충돌 유일화: ${codeConflicts.join(", ")}`);

    // 검증: 상태별 건수 대조
    if (APPLY) {
        const pgCounts = await prisma.organization.groupBy({ by: ["status"], _count: true, where: { purgedAt: null } });
        console.log("\nPG 상태별 건수:", JSON.stringify(pgCounts));
    }

    await prisma.$disconnect();
    console.log("\n=== 완료 ===");
}

run().catch((err) => { console.error(err); process.exit(1); });
