import { prisma } from '../src/lib/prisma.js';

async function main() {
  const UID = '61XJwduc5OObtwjXZXGfSoTi4dz2';
  const EMAIL = 'tester@socialprism.co.kr';
  const NAME = '이몽룡';
  const ORG_ID = 'cmphuqfo30000phuaxrzz0knf'; // 테스트 사회복지관

  console.log(`[1/1] DB에 ${EMAIL} (${NAME}) 사용자 추가 중...`);
  const user = await prisma.user.upsert({
    where: { id: UID },
    update: {
      email: EMAIL,
      name: NAME,
      role: 'admin',
      organizationId: ORG_ID,
    },
    create: {
      id: UID,
      email: EMAIL,
      name: NAME,
      role: 'admin',
      organizationId: ORG_ID,
    },
  });
  console.log(`✅ 완료: ${user.name} (${user.email}) 계정이 ${user.role} 역할로 등록되었습니다.`);
}

main()
  .catch((err) => console.error(err))
  .finally(() => prisma.$disconnect());
