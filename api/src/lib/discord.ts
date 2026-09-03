// Cloud Run API용 Discord Webhook 전송 유틸.
// functions/src/discord.ts의 이식본 — DISCORD_WEBHOOK_URL 환경변수를 읽어 Embed 알림을 보낸다.
// 미설정 시 no-op(로컬·CI·미설정 환경 무영향).

import { logger } from './logger.js';

export interface DiscordAlertOptions {
  title: string;
  description: string;
  color?: number; // 디스코드 색상 코드 (기본: 파란색)
  fields?: { name: string; value: string; inline?: boolean }[];
}

/**
 * Discord Webhook으로 알림 메시지(Embed 형태)를 전송한다.
 * 환경 변수 DISCORD_WEBHOOK_URL이 설정되어 있어야 동작한다.
 */
export async function sendDiscordAlert({
  title,
  description,
  color = 3447003, // 기본 파란색 (기관 신청 알림과 톤 통일)
  fields = [],
}: DiscordAlertOptions): Promise<void> {
  const url = process.env.DISCORD_WEBHOOK_URL;
  if (!url) {
    logger.warn({ title }, 'DISCORD_WEBHOOK_URL 미설정 — 알림을 발송하지 않습니다');
    return;
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        embeds: [
          {
            title,
            description: description.substring(0, 4000), // Discord 본문 길이 제한 방어
            color,
            timestamp: new Date().toISOString(),
            fields,
          },
        ],
      }),
    });

    if (!response.ok) {
      logger.warn({ status: response.status }, 'Discord 웹훅 전송 실패');
    }
  } catch (e) {
    logger.error({ err: e }, 'Discord 웹훅 요청 에러');
  }
}
