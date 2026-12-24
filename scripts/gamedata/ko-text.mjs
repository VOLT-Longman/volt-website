/**
 * 한국어 패치 global.ini 의 글에서 패치 제작자가 붙인 덧말을 떼어 낸다. 게임 원문에는 없는 글이다.
 *
 * 부품 이름 뒤의 사양 표시: "카마 [산업/S3/C]" · "아버 MH1 채광 레이저 [채광/S1]" · "홀드스트롱 [실드/S4]"
 *   → [분류/S크기] 또는 [분류/S크기/등급]. 5.0.205.33738 과 함께 설치된 한국어 패치(2026-12-22)에서 함선 부품 이름 503줄에 붙어 있다.
 *     4.10 때 패치에는 없던 표시라 그때 뽑은 자료에는 이름만 있었다.
 * "허스턴 [Hurston]" 같은 영문 병기는 사양 표시가 아니므로 건드리지 않는다.
 */
const SPEC_SUFFIX = /\s*\[[^\]\[/]+\/S\d+(?:\/[A-D])?\]\s*$/;

export function stripKoSpecSuffix(text) {
    if (typeof text !== 'string') return text;
    const cut = text.replace(SPEC_SUFFIX, '').trim();
    return cut || text;
}
