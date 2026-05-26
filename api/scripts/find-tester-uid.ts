import { auth } from '../src/lib/firebaseAdmin.js';

async function main() {
  const email = 'tester@example.com';
  try {
    const user = await auth.getUserByEmail(email);
    console.log(`=== TESTER USER INFO ===`);
    console.log(`UID: ${user.uid}`);
    console.log(`Email: ${user.email}`);
    console.log(`DisplayName: ${user.displayName}`);
  } catch (err) {
    console.error('실패:', err);
  }
}

main().then(() => process.exit(0));
