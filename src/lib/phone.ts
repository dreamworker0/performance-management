/**
 * 전화·문자 바로가기용 번호 판별.
 *
 * 저장된 연락처는 사람이 입력한 문자열이라 하이픈·공백·괄호가 섞여 있다.
 * `tel:`/`sms:` 링크에는 숫자만 넣고, 전화번호로 보기 어려운 값이면 링크를 만들지 않는다.
 */

/** 링크에 넣을 숫자만 남긴다. 전화번호 모양이 아니면 null. */
export function toDialableNumber(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^0-9]/g, '');
  // 0으로 시작하는 9~11자리(휴대폰·지역번호·070) 또는 15xx·16xx·18xx 대표번호 8자리
  if (/^0\d{8,10}$/.test(digits)) return digits;
  if (/^1[5-9]\d{6}$/.test(digits)) return digits;
  return null;
}

/** 문자를 받을 수 있는 휴대폰 번호(010·011·016~019)인가. 유선·대표번호에는 문자 버튼을 띄우지 않는다. */
export function isMobileNumber(dialable: string | null): boolean {
  return dialable !== null && /^01[016789]\d{7,8}$/.test(dialable);
}
