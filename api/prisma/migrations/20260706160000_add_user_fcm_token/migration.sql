-- users.fcmToken 추가 — Firestore users/{uid}.fcmToken에서 이관 (nullable, 비파괴)
ALTER TABLE "users" ADD COLUMN "fcmToken" VARCHAR(512);
