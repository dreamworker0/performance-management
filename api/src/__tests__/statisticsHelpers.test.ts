// 통계 순수 집계 헬퍼(services/statisticsHelpers.ts) 단위 테스트
import { describe, it, expect } from 'vitest';
import {
  parseCategoryIds,
  ageBandLabel,
  loadAnalyzeFields,
  extraBucketLabel,
  buildExtraItems,
  initExtraMaps,
  accumulateExtra,
  buildExtraResponse,
  type AnalyzeField,
  type GenderBucket,
} from '../services/statisticsHelpers.js';

describe('parseCategoryIds — 쿼리 파라미터 정규화', () => {
  it('undefined/빈 값은 빈 배열', () => {
    expect(parseCategoryIds(undefined)).toEqual([]);
    expect(parseCategoryIds('')).toEqual([]);
  });

  it('콤마 구분 문자열을 분해하고 공백을 제거한다', () => {
    expect(parseCategoryIds('a, b ,c')).toEqual(['a', 'b', 'c']);
  });

  it('배열 + 콤마 혼합 입력을 평탄화하고 빈 항목을 거른다', () => {
    expect(parseCategoryIds(['a,b', ' c ', ''])).toEqual(['a', 'b', 'c']);
  });
});

describe('ageBandLabel — 만 나이 연령대 계산', () => {
  const ref = new Date('2026-06-15T00:00:00Z');

  it('생년월일 없으면 미상', () => {
    expect(ageBandLabel(null, ref)).toBe('미상');
  });

  it('기준일이 생일 이전이면 만 나이에서 1을 뺀다 (연령대 경계)', () => {
    // 1996-07-01생: 2026-06-15 기준 만 29세 → 20대 (생일 안 지남)
    expect(ageBandLabel(new Date('1996-07-01T00:00:00Z'), ref)).toBe('20대');
    // 1996-06-01생: 만 30세 → 30대 (생일 지남)
    expect(ageBandLabel(new Date('1996-06-01T00:00:00Z'), ref)).toBe('30대');
  });

  it('생일 당일은 새 나이로 계산한다', () => {
    // 1996-06-15생: 기준일 당일 → 만 30세 → 30대
    expect(ageBandLabel(new Date('1996-06-15T00:00:00Z'), ref)).toBe('30대');
  });

  it('90세 이상은 90대 이상으로 묶는다', () => {
    expect(ageBandLabel(new Date('1930-01-01T00:00:00Z'), ref)).toBe('90대 이상');
    expect(ageBandLabel(new Date('1920-01-01T00:00:00Z'), ref)).toBe('90대 이상');
  });

  it('10세 미만은 0대', () => {
    expect(ageBandLabel(new Date('2020-01-01T00:00:00Z'), ref)).toBe('0대');
  });

  it('미래 출생(데이터 오류)은 미상', () => {
    expect(ageBandLabel(new Date('2030-01-01T00:00:00Z'), ref)).toBe('미상');
  });
});

describe('loadAnalyzeFields — 커스텀 필드 정의 파싱', () => {
  it('배열이 아니면 빈 배열', () => {
    expect(loadAnalyzeFields(null)).toEqual([]);
    expect(loadAnalyzeFields({})).toEqual([]);
    expect(loadAnalyzeFields('str')).toEqual([]);
  });

  it('analyze=true이고 select/number/date 타입만 채택한다', () => {
    const defs = [
      { key: 'a', label: 'A', type: 'select', analyze: true },
      { key: 'b', label: 'B', type: 'text', analyze: true },      // text 제외
      { key: 'c', label: 'C', type: 'number', analyze: false },   // analyze=false 제외
      { key: 'd', label: 'D', type: 'date', analyze: true },
    ];
    const out = loadAnalyzeFields(defs);
    expect(out.map((f) => f.key)).toEqual(['a', 'd']);
  });

  it('dateGranularity 기본값은 year', () => {
    const out = loadAnalyzeFields([
      { key: 'd1', label: 'D1', type: 'date', analyze: true },
      { key: 'd2', label: 'D2', type: 'date', analyze: true, dateGranularity: 'month' },
    ]);
    expect(out[0]!.dateGranularity).toBe('year');
    expect(out[1]!.dateGranularity).toBe('month');
  });
});

describe('extraBucketLabel — 원시값 → 버킷 라벨', () => {
  const selectField: AnalyzeField = { key: 's', label: 'S', type: 'select', dateGranularity: 'year' };
  const numField: AnalyzeField = { key: 'n', label: 'N', type: 'number', bucketSize: 10, dateGranularity: 'year' };
  const numFieldNoBucket: AnalyzeField = { key: 'n', label: 'N', type: 'number', dateGranularity: 'year' };
  const dateFieldY: AnalyzeField = { key: 'd', label: 'D', type: 'date', dateGranularity: 'year' };
  const dateFieldM: AnalyzeField = { key: 'd', label: 'D', type: 'date', dateGranularity: 'month' };

  it('빈 값(null/undefined/빈 문자열)은 null — 집계 제외', () => {
    expect(extraBucketLabel(selectField, null)).toBeNull();
    expect(extraBucketLabel(selectField, {})).toBeNull();
    expect(extraBucketLabel(selectField, { s: '' })).toBeNull();
  });

  it('select는 값 그대로', () => {
    expect(extraBucketLabel(selectField, { s: '독거' })).toBe('독거');
  });

  it('number는 bucketSize 단위 구간 라벨', () => {
    expect(extraBucketLabel(numField, { n: 27 })).toBe('20~29');
    expect(extraBucketLabel(numField, { n: 30 })).toBe('30~39');
    expect(extraBucketLabel(numField, { n: '15' })).toBe('10~19'); // 문자열 숫자 허용
  });

  it('bucketSize 없는 number는 값 그대로, 숫자 아니면 null', () => {
    expect(extraBucketLabel(numFieldNoBucket, { n: 7 })).toBe('7');
    expect(extraBucketLabel(numFieldNoBucket, { n: 'abc' })).toBeNull();
  });

  it('date는 granularity에 따라 연/월 단위로 자른다', () => {
    expect(extraBucketLabel(dateFieldY, { d: '2024-03-15' })).toBe('2024');
    expect(extraBucketLabel(dateFieldM, { d: '2024-03-15' })).toBe('2024-03');
  });
});

describe('accumulateExtra + buildExtraItems — 누적과 정렬', () => {
  const fields: AnalyzeField[] = [
    { key: 'grade', label: '등급', type: 'select', options: ['상', '중', '하'], dateGranularity: 'year' },
    { key: 'score', label: '점수', type: 'number', bucketSize: 10, dateGranularity: 'year' },
  ];

  it('성별 키별로 누적된다', () => {
    const maps = initExtraMaps(fields);
    accumulateExtra(fields, maps, { grade: '상', score: 85 }, 'male');
    accumulateExtra(fields, maps, { grade: '상', score: 12 }, 'female');
    accumulateExtra(fields, maps, { grade: '하' }, 'unknown'); // score 누락 — grade만 누적

    const grade = maps.get('grade')!;
    expect(grade.get('상')).toEqual({ male: 1, female: 1, unknown: 0 });
    expect(grade.get('하')).toEqual({ male: 0, female: 0, unknown: 1 });
    expect(maps.get('score')!.size).toBe(2);
  });

  it('select는 options 정의 순서로 정렬한다', () => {
    const m = new Map<string, GenderBucket>([
      ['하', { male: 5, female: 0, unknown: 0 }],
      ['상', { male: 1, female: 0, unknown: 0 }],
      ['미정의값', { male: 9, female: 0, unknown: 0 }], // options 밖 → 맨 뒤
    ]);
    const items = buildExtraItems(fields[0]!, m);
    expect(items.map((i) => i.value)).toEqual(['상', '하', '미정의값']);
  });

  it('number는 숫자 기준 오름차순 정렬한다 (사전순 아님)', () => {
    const m = new Map<string, GenderBucket>([
      ['100~109', { male: 1, female: 0, unknown: 0 }],
      ['20~29', { male: 1, female: 0, unknown: 0 }],
      ['0~9', { male: 1, female: 0, unknown: 0 }],
    ]);
    const items = buildExtraItems(fields[1]!, m);
    expect(items.map((i) => i.value)).toEqual(['0~9', '20~29', '100~109']);
  });

  it('total 0인 버킷은 응답에서 제외한다', () => {
    const m = new Map<string, GenderBucket>([
      ['상', { male: 0, female: 0, unknown: 0 }],
      ['중', { male: 2, female: 1, unknown: 0 }],
    ]);
    const items = buildExtraItems(fields[0]!, m);
    expect(items).toEqual([{ value: '중', male: 2, female: 1, unknown: 0, total: 3 }]);
  });
});

describe('buildExtraResponse — 응답 변환', () => {
  it('items가 빈 필드는 응답에서 제외한다', () => {
    const fields: AnalyzeField[] = [
      { key: 'a', label: 'A', type: 'select', dateGranularity: 'year' },
      { key: 'b', label: 'B', type: 'select', dateGranularity: 'year' },
    ];
    const maps = initExtraMaps(fields);
    accumulateExtra(fields, maps, { a: 'x' }, 'male'); // b는 값 없음

    const res = buildExtraResponse(fields, maps);
    expect(res).toHaveLength(1);
    expect(res[0]!.key).toBe('a');
    expect(res[0]!.items).toEqual([{ value: 'x', male: 1, female: 0, unknown: 0, total: 1 }]);
  });
});
