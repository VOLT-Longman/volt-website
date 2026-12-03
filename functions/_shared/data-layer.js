// data/ship-live-stats.js 같은 `window.X = {...};` 데이터 레이어 파일을 객체로 파싱한다.
export function parseDataLayerJs(text, varName) {
  const marker = `window.${varName} = `;
  const start = text.indexOf(marker);
  if (start === -1) throw new Error(`데이터 레이어 파싱 실패: ${varName} 할당을 찾지 못함`);
  let body = text.slice(start + marker.length).trim();
  if (body.endsWith(';')) body = body.slice(0, -1);
  return JSON.parse(body);
}
