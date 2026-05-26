import { PrismaClient } from '@prisma/client';
import admin from 'firebase-admin';

// Firebase Admin SDK 초기화
if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.applicationDefault(),
    projectId: "performance-management-e52ed",
  });
}

const prisma = new PrismaClient();

async function main() {
  const uid = 'sehm04g4TsOwfX0um8fQhHz7dq33';
  
  // 1. Prisma DB에서 사용자 역할 superAdmin으로 지정하고 소속 기관/팀 정보 null로 초기화
  const updated = await prisma.user.update({
    where: { id: uid },
    data: { 
      role: 'superAdmin',
      organizationId: null,
      teamId: null,
      phone: null
    },
  });
  console.log('1. Successfully restored user in Neon DB:', updated);

  // 2. Firebase Auth Custom Claims 복구 (orgId를 완전히 제거)
  await admin.auth().setCustomUserClaims(uid, { role: 'superAdmin' });
  console.log('2. Successfully restored Firebase Auth Custom Claims to { role: "superAdmin" }');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
