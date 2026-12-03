(function initVoltTheme() {
  'use strict';

  // VOLT는 다크 전용이다 (F-2). 과거 사용자의 volt-theme=light 저장값은
  // 라이트 CSS가 제거되어 의미가 없으므로 흔적을 지운다.
  try {
    localStorage.removeItem('volt-theme');
  } catch (_error) {
    // localStorage 접근 실패(프라이빗 모드 등)는 테마 고정에 영향 없음
  }

  window.addEventListener('DOMContentLoaded', () => {
    // main.js normally registers its startup listener after this file.
    window.setTimeout(() => {
      if (window.VOLT_APP) return;
      const splash = document.getElementById('loading-splash');
      if (splash) splash.hidden = false;
      document.documentElement.removeAttribute('data-direct-entry');
    }, 0);
  });
  document.documentElement.setAttribute('data-theme', 'dark');

  // 다른 화면 주소(#routes 등)로 바로 들어오면 첫 화면을 그리지 않는다(css/styles.css html[data-direct-entry]).
  // 첫 화면 그림(히어로)은 index.html 에서 loading="lazy" 라서 이때는 받지도 않는다.
  // 첫 화면으로 들어올 때는 그림 요소가 문서에 나타나는 즉시 바로 받게 바꾼다(받는 곳은 그림 요소 하나뿐이다).
  if (/^#(?!home(-highlights)?$)./.test(window.location.hash)) {
    document.documentElement.setAttribute('data-direct-entry', '');
  } else {
    const heroWatch = new MutationObserver(() => {
      const hero = document.querySelector('.hero-cine-image');
      if (!hero) return;
      hero.loading = 'eager';
      heroWatch.disconnect();
    });
    heroWatch.observe(document.documentElement, { childList: true, subtree: true });
  }
})();
