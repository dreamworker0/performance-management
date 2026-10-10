import { describe, it, expect, vi, beforeEach } from 'vitest';

// 단체 유형이 여러 개가 되면서(2026-10-10) 응답 모양이 바뀌었다. Hosting과 Cloud Run은 따로
// 배포되므로 한동안 새 화면이 옛 API를, 옛 화면이 새 API를 부른다 — 양쪽 다 깨지지 않아야 한다.
const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('../../lib/api/client', () => ({ apiFetch }));

import { getPartners, createPartner, updatePartner, previewPartnerMerge, mergePartners } from '../../lib/api/partners';

const SHOP = { id: 't-shop', name: '상가(공항동)' };
const DONOR = { id: 't-donor', name: '후원처' };

beforeEach(() => apiFetch.mockReset());

describe('단체 API 클라이언트 — 다중 유형', () => {
  it('새 API 응답(partnerTypes)은 그대로 쓰고 레거시 칸은 걷어낸다', async () => {
    apiFetch.mockResolvedValueOnce([
      { id: 'p1', name: '미누플레르', partnerTypeId: SHOP.id, partnerType: SHOP, partnerTypes: [SHOP, DONOR] },
    ]);

    const [p] = await getPartners();

    expect(p!.partnerTypes).toEqual([SHOP, DONOR]);
    expect(p).not.toHaveProperty('partnerType');
    expect(p).not.toHaveProperty('partnerTypeId');
  });

  it('옛 API 응답(partnerType 하나)도 배열로 감싸 화면이 깨지지 않는다', async () => {
    apiFetch.mockResolvedValueOnce([{ id: 'p1', name: '미누플레르', partnerTypeId: SHOP.id, partnerType: SHOP }]);

    const [p] = await getPartners();

    expect(p!.partnerTypes).toEqual([SHOP]);
  });

  it('등록·수정은 유형 목록과 함께 옛 API용 첫 유형(partnerTypeId)을 실어 보낸다', async () => {
    apiFetch.mockResolvedValue({ id: 'p1', name: '미누플레르', partnerTypes: [SHOP, DONOR] });

    await createPartner({ name: '미누플레르', partnerTypeIds: [SHOP.id, DONOR.id] });
    await updatePartner('p1', { partnerTypeIds: [DONOR.id] });
    await updatePartner('p1', { contactName: '김사장' });

    expect(JSON.parse(apiFetch.mock.calls[0]![1].body)).toEqual({
      name: '미누플레르', partnerTypeIds: [SHOP.id, DONOR.id], partnerTypeId: SHOP.id,
    });
    expect(JSON.parse(apiFetch.mock.calls[1]![1].body)).toEqual({ partnerTypeIds: [DONOR.id], partnerTypeId: DONOR.id });
    // 유형을 건드리지 않는 수정에는 유형을 싣지 않는다
    expect(JSON.parse(apiFetch.mock.calls[2]![1].body)).toEqual({ contactName: '김사장' });
  });

  it('병합 미리보기와 실행은 각자의 경로로 보낸다', async () => {
    apiFetch.mockResolvedValue({});

    await previewPartnerMerge({ keepId: 'p1', mergeId: 'p2' });
    await mergePartners({ keepId: 'p1', mergeId: 'p2' });

    expect(apiFetch.mock.calls[0]![0]).toBe('/partners/merge/preview');
    expect(apiFetch.mock.calls[1]![0]).toBe('/partners/merge');
    expect(apiFetch.mock.calls[1]![1]).toMatchObject({ method: 'POST' });
  });
});
