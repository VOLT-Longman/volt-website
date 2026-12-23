/**
 * 관리 화면 사진 올리기: 올리기 전에 브라우저에서 줄일 크기를 정하는 계산 모음.
 * 서버(Workers)에는 사진을 다루는 도구가 없어, 큰 원본이 그대로 저장되던 것을 관리 화면에서 막는다.
 * 화면 조작(canvas)은 admin.js 의 prepareImageForUpload 가 하고, 여기에는 시험할 수 있는 순수 계산만 둔다.
 * 브라우저에서는 window.VOLT_IMAGE_RESIZE, Node(시험)에서는 module.exports 로 내보낸다.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VOLT_IMAGE_RESIZE = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  // 긴 쪽 최대 길이(px). avatar: 운영진 사진 · 협력함대 로고(화면에서는 80~128px 칸). photo: 갤러리 사진.
  const MAX_EDGE = { avatar: 512, photo: 2000 };
  const WEBP_QUALITY = 0.85;
  // 줄일 필요가 없고 이 용량 이하인 파일은 손대지 않는다.
  const KEEP_SMALL_BYTES = 200 * 1024;
  // canvas 가 제대로 읽히는지 볼 때 칠하는 색(rgba)과 허용 오차.
  const PROBE_COLOR = [200, 30, 90, 255];
  const PROBE_TOLERANCE = 12;

  function maxEdgeFor(use) {
    return MAX_EDGE[use] || MAX_EDGE.photo;
  }

  // 비율을 지키며 긴 쪽을 maxEdge 안에 넣는다. 작은 사진은 키우지 않는다.
  function fitWithin(width, height, maxEdge) {
    const w = Math.floor(Number(width));
    const h = Math.floor(Number(height));
    const limit = Math.floor(Number(maxEdge));
    if (!(w > 0) || !(h > 0) || !(limit > 0)) return null;
    const scale = Math.min(1, limit / Math.max(w, h));
    if (scale === 1) return { width: w, height: h, resized: false };
    return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)), resized: true };
  }

  // 움직이는 WebP 는 canvas 로 다시 만들면 첫 장면만 남는다: 원본 그대로 올린다.
  function isAnimatedWebp(bytes) {
    if (!bytes || bytes.length < 21) return false;
    const text = (start) => String.fromCharCode(bytes[start], bytes[start + 1], bytes[start + 2], bytes[start + 3]);
    return text(0) === 'RIFF' && text(8) === 'WEBP' && text(12) === 'VP8X' && (bytes[20] & 0x02) !== 0;
  }

  // 움직이는 PNG(APNG)도 마찬가지다: 첫 그림 자료(IDAT) 앞에 acTL 조각이 있으면 움직이는 PNG 다.
  // 받은 앞부분 안에서 IDAT 를 못 찾으면(판단할 수 없음) 움직이는 것으로 보고 원본을 지킨다.
  function isAnimatedPng(bytes) {
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (!bytes || bytes.length < 16 || signature.some((value, index) => bytes[index] !== value)) return false;
    let offset = 8;
    while (offset + 8 <= bytes.length) {
      const length = ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
      const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
      if (type === 'acTL') return true;
      if (type === 'IDAT' || type === 'IEND') return false;
      offset += 12 + length;
    }
    return true;
  }

  // 줄일 필요가 없는(이미 한도 안인) 작은 파일은 다시 만들지 않는다: 로고의 색과 가장자리가 그대로 남는다.
  function isAlreadySmall(target, fileSize) {
    return Boolean(target) && target.resized === false && Number(fileSize) > 0 && Number(fileSize) <= KEEP_SMALL_BYTES;
  }

  // canvas 를 읽지 못하게 막는 브라우저 · 확장 프로그램은 빈 그림이나 흐트러진 그림을 돌려준다.
  // 시험 그림을 WebP 로 만들었다가 다시 읽은 값(rgba 배열)이 칠한 색과 같은지 본다. 손실 압축만큼의 차이는 허용한다.
  function probeMatches(pixels, tolerance) {
    if (!pixels || pixels.length < 4 || pixels.length % 4 !== 0) return false;
    const limit = Number.isFinite(tolerance) ? tolerance : PROBE_TOLERANCE;
    for (let index = 0; index < pixels.length; index += 4) {
      for (let channel = 0; channel < 4; channel += 1) {
        if (Math.abs(pixels[index + channel] - PROBE_COLOR[channel]) > limit) return false;
      }
    }
    return true;
  }

  // 다시 만든 파일이 WebP 가 아니거나(브라우저가 못 만듦) 원본보다 작지 않으면 원본을 쓴다.
  function shouldKeepOriginal(originalSize, encoded) {
    if (!encoded || encoded.type !== 'image/webp') return true;
    return !(encoded.size > 0) || encoded.size >= originalSize;
  }

  function formatBytes(bytes) {
    const value = Number(bytes);
    if (!Number.isFinite(value) || value < 0) return '';
    if (value < 1024) return `${Math.round(value)}B`;
    if (value < 1024 * 1024) return `${Math.round(value / 1024)}KB`;
    return `${(value / (1024 * 1024)).toFixed(2)}MB`;
  }

  // 관리자에게 보여 줄 한 줄. 예: "2.46MB → 41KB · 1122×1402 → 410×512"
  function describeChange(result) {
    if (!result?.changed) return '';
    const sizes = `${formatBytes(result.originalSize)} → ${formatBytes(result.size)}`;
    const resized = result.originalWidth !== result.width || result.originalHeight !== result.height;
    return resized ? `${sizes} · ${result.originalWidth}×${result.originalHeight} → ${result.width}×${result.height}` : sizes;
  }

  return { MAX_EDGE, WEBP_QUALITY, KEEP_SMALL_BYTES, PROBE_COLOR, maxEdgeFor, fitWithin, isAnimatedWebp, isAnimatedPng, isAlreadySmall, probeMatches, shouldKeepOriginal, formatBytes, describeChange };
});
