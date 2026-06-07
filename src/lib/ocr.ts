import { getFunctions, httpsCallable } from 'firebase/functions';
import app from './firebase';

const functions = getFunctions(app, 'asia-northeast3');

/**
 * 계기판 OCR — 사진에서 누적Km(+배터리%) 추출
 * @param {string} imageBase64 - base64 인코딩된 이미지
 * @param {string} mimeType - 이미지 MIME 타입 (image/jpeg 등)
 * @param {boolean} isElectric - 전기차 여부
 * @returns {Promise<{km: number|null, battery: number|null, raw: string}>}
 */
export const ocrDashboard = async (imageBase64: string, mimeType: string, isElectric = false) => {
    const callable = httpsCallable(functions, 'ocrDashboard', { timeout: 60000 });
    const result = await callable({ imageBase64, mimeType, isElectric });
    return result.data;
};

/**
 * 고유번호증 OCR — 문서 유형 판별 + 정보 추출 + 검증
 * @param {string} imageUrl - Storage에 저장된 이미지 URL
 * @param {string} orgName - 입력한 기관명
 * @returns {Promise<{documentType, uniqueNumber, extractedName, nameMatch, address, aiVerified, rejected, rejectReason}>}
 */
export const ocrDocumentVerify = async (imageUrl: string, orgName: string) => {
    const callable = httpsCallable(functions, 'ocrDocument', { timeout: 120000 });
    
    // Firebase Storage URL에서 storagePath 추출
    let storagePath: string | null = null;
    try {
        const decodedUrl = decodeURIComponent(imageUrl);
        const match = decodedUrl.match(/\/o\/(.+?)\?/);
        if (match && match[1]) {
            storagePath = match[1];
        } else {
            const oIndex = imageUrl.indexOf('/o/');
            if (oIndex !== -1) {
                const afterO = imageUrl.substring(oIndex + 3);
                const qIndex = afterO.indexOf('?');
                const rawPath = qIndex !== -1 ? afterO.substring(0, qIndex) : afterO;
                storagePath = decodeURIComponent(rawPath);
            }
        }
    } catch (err) {
        console.error('Failed to parse storagePath from imageUrl:', err);
    }

    const result = await callable({ storagePath, orgName });
    return result.data;
};
