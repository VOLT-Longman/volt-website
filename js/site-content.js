/**
 * Static site-content renderers extracted from main.js.
 *
 * Data and shared helpers are injected by main.js so this module remains
 * independent of global application state and CMS refresh order.
 */
(function () {
    'use strict';

    let getData;
    let escapeHtml;
    let tx;
    let txArr;
    let i18nT;
    let renderTradeSupport;

    function init(deps) {
        ({ getData, escapeHtml, tx, txArr, i18nT, renderTradeSupport } = deps || {});
    }

    // 연혁의 연도는 실제 연도로 보여 준다. 예전에 게임 속 연도(실제 + 930, 예: 2956)로 적어 둔 줄은
    // 화면에서만 실제 연도로 바꾼다(저장된 값은 그대로 둔다).
    const GAME_YEAR_OFFSET = 930;
    function realYearLabel(label) {
        return String(label ?? '').replace(/^(\d{4})(?=\D|$)/, (year) => (Number(year) >= 2900 ? String(Number(year) - GAME_YEAR_OFFSET) : year));
    }

    function renderTimeline() {
        const container = document.getElementById('timeline-list');
        const timeline = getData?.().timeline;
        if (!container || !Array.isArray(timeline)) return;
        container.innerHTML = timeline.map((item) => `
            <div class="timeline-item reveal">
                <div class="timeline-date">${escapeHtml(realYearLabel(item.date))}</div>
                <div class="timeline-title">${escapeHtml(tx(item, 'title'))}</div>
                <div class="timeline-desc">${escapeHtml(tx(item, 'description'))}</div>
            </div>`).join('');
    }

    function renderHubFeatures() {
        const container = document.getElementById('hub-features');
        const features = getData?.().hub?.features;
        if (!container || !Array.isArray(features)) return;
        container.innerHTML = features.map((feature) => `
            <div class="hub-feature reveal">
                <h4>${escapeHtml(tx(feature, 'title'))}</h4>
                <ul>${txArr(feature, 'items').map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
            </div>`).join('');
    }

    function renderJoinSteps() {
        const container = document.getElementById('join-steps');
        const joinSteps = getData?.().joinSteps;
        if (!container || !Array.isArray(joinSteps)) return;
        container.innerHTML = joinSteps.map((step) => `
            <div class="join-step reveal">
                <div class="step-number">${escapeHtml(String(step.number))}</div>
                <h3>${escapeHtml(tx(step, 'title'))}</h3>
                <p>${escapeHtml(tx(step, 'description'))}</p>
            </div>`).join('');
    }

    function renderPolicy() {
        const container = document.getElementById('policy-list');
        const policy = getData?.().policy;
        if (!container || !Array.isArray(policy?.sections)) return;
        container.innerHTML = `<div class="policy-updated">${escapeHtml(i18nT('policy.lastUpdatedLabel', '최종 업데이트:'))} ${escapeHtml(policy.lastUpdated)}</div>
            ${policy.sections.map(renderPolicySection).join('')}`;
    }

    function renderPolicySection(section, index) {
        const sectionId = `policy-section-${index + 1}`;
        const notice = section.notice ? `<div class="policy-notice">${escapeHtml(tx(section, 'notice'))}</div>` : '';
        return `<div class="policy-section reveal" id="${sectionId}">
            <div class="policy-section-heading">
                <h3 class="policy-section-title">${escapeHtml(tx(section, 'title'))}</h3>
                <button class="policy-anchor-copy" type="button" data-policy-index="${index + 1}" title="${escapeHtml(i18nT('audit.copy', '링크 복사'))}" aria-label="${escapeHtml(tx(section, 'title'))} ${escapeHtml(i18nT('audit.copy', '링크 복사'))}"><span class="icon-link" aria-hidden="true"></span></button>
            </div>
            ${notice}
            <div class="policy-items">${section.items.map((item) => `<div class="policy-item"><span class="policy-num">${escapeHtml(tx(item, 'num'))}</span><span class="policy-text">${escapeHtml(tx(item, 'text'))}</span></div>`).join('')}</div>
        </div>`;
    }

    // FAQ 답변 아래에 붙이는 "그 화면 열기" 링크. 사이트 안 화면만 허용한다.
    const FAQ_ROUTES = ['join', 'policy', 'hub'];

    function renderFaq() {
        const container = document.getElementById('faq-list');
        const faq = getData?.().faq;
        if (!container || !Array.isArray(faq)) return;
        container.innerHTML = `<div class="faq-accordion">${faq.map((item, index) => `
            <div class="faq-item reveal" id="faq-item-${index}">
                <button class="faq-question" id="faq-q-${index}" aria-expanded="false" aria-controls="faq-ans-${index}">
                    <span>${escapeHtml(tx(item, 'q'))}</span>
                    <span class="faq-icon" aria-hidden="true">+</span>
                </button>
                <div class="faq-answer" id="faq-ans-${index}" role="region" aria-labelledby="faq-q-${index}" hidden>
                    <div class="faq-answer-inner">
                        <p>${escapeHtml(tx(item, 'a'))}</p>
                        ${FAQ_ROUTES.includes(item.route) ? `<a class="faq-launch" href="#${escapeHtml(item.route)}">${escapeHtml(tx(item, 'action'))} →</a>` : ''}
                    </div>
                </div>
            </div>`).join('')}</div>`;
    }

    function renderTradeGuide() {
        const container = document.getElementById('guide-list');
        const tradeGuide = getData?.().tradeGuide;
        if (!container || !Array.isArray(tradeGuide)) return;
        container.innerHTML = tradeGuide.map((guide) => `
            <div class="guide-card reveal">
                ${Number.isInteger(guide.step) ? `<span class="guide-step">${escapeHtml(i18nT('guide.step', '{n}단계').replace('{n}', guide.step))}</span>` : ''}
                <h3>${escapeHtml(tx(guide, 'title'))}</h3>
                <p>${escapeHtml(tx(guide, 'content'))}</p>
                <ol class="guide-instructions">${txArr(guide, 'steps').map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ol>
                ${['routes', 'routes?setup=1', 'routes?tab=tour', 'trade-planner', 'market', 'hub'].includes(guide.route) ? `<a class="guide-launch" href="#${escapeHtml(guide.route)}">${escapeHtml(tx(guide, 'action'))} →</a>` : ''}
            </div>`).join('');
        renderTradeSupport?.();
    }

    window.VOLT_SITE_CONTENT = {
        init,
        renderTimeline,
        renderHubFeatures,
        renderJoinSteps,
        renderPolicy,
        renderFaq,
        renderTradeGuide,
    };
})();
