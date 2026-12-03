/**
 * VOLT 공식·외부 도구 (#links) — window.VOLT_LINKS
 *
 * RSI 공식 페이지와 VOLT가 만들지 않는 커뮤니티 도구를 "언제 쓰는지"와 함께 모아 둔 읽는 화면이다.
 * 로드: index.html 에 없다. #links 를 처음 열 때 VOLT_HELPER.loadTool('links') 이 받는다(js/helper-common.js TABS).
 * 이 파일은 실행될 때 #links-app 에 그리고, 언어가 바뀌면 다시 그린다.
 *
 * 주소: #links?g=<묶음>   g = official | hangar | ccu | maps | trade | wiki  (모르는 값은 조용히 무시)
 *
 * 규칙
 * - 글자 링크만 둔다: 로고·틀(iframe)·화면 갈무리 없음. 바깥 링크는 새 탭 + rel="noopener noreferrer".
 * - 설명은 모두 VOLT가 직접 쓴 글이다. 다른 사이트의 소개 글을 옮기지 않는다.
 * - 소유자가 빼기로 한 외부 도구는 싣지 않는다(2026-12-03 결정. 이름은 공개 파일에 적지 않는다).
 * - 주소는 2026-12-03 에 하나씩 열어 확인했다. 확인하지 못한 사이트는 싣지 않았다.
 * - DOM 은 createElement/textContent 로만 만든다(HTML 문자열을 넣지 않는다).
 */
(function () {
    'use strict';

    const H = window.VOLT_HELPER;
    const el = H.el;
    const lang = () => (window.VOLT_I18N?.getLang?.() === 'en' ? 'en' : 'ko');
    const pick = (value) => (value && typeof value === 'object' ? value[lang()] ?? value.ko : value);

    const TEXT = {
        ko: {
            notice: '아래 사이트는 VOLT가 운영하지 않습니다. 주소와 내용은 각 사이트 사정으로 바뀔 수 있고, 그 안의 정보는 해당 사이트가 책임집니다.',
            checked: '주소 확인: 2026.12.03',
            jump: '묶음으로 바로 가기',
            newTab: '새 탭에서 열림',
            howto: '쓰는 법',
            inVolt: 'VOLT에서 보기',
            official: '공식',
            community: '커뮤니티',
        },
        en: {
            notice: 'VOLT does not run the sites below. Their addresses and content can change at any time, and each site is responsible for its own information.',
            checked: 'Addresses checked: 2026-12-03',
            jump: 'Jump to a group',
            newTab: 'opens in a new tab',
            howto: 'How to use it',
            inVolt: 'See it in VOLT',
            official: 'Official',
            community: 'Community',
        },
    };
    const t = H.translator(TEXT);

    // 묶음과 항목. url: 바깥 주소. volt: 같은 일을 하는 VOLT 화면(있을 때만). steps: "쓰는 법".
    const GROUPS = [
        {
            id: 'official',
            title: { ko: '공식 (RSI)', en: 'Official (RSI)' },
            lead: { ko: 'Cloud Imperium Games가 직접 운영하는 페이지입니다. 소문보다 여기를 먼저 확인하세요.', en: 'Pages run by Cloud Imperium Games itself. Check here before trusting a rumour.' },
            items: [
                {
                    name: { ko: 'RSI 서버 상태', en: 'RSI Status' },
                    url: 'https://status.robertsspaceindustries.com/',
                    desc: {
                        ko: '접속이 안 되거나 자꾸 튕길 때, 내 컴퓨터 문제인지 서버 문제인지 가장 먼저 확인하는 곳입니다. 점검과 장애 공지가 여기에 올라옵니다.',
                        en: 'The first place to look when you cannot log in or keep getting disconnected: it tells you whether the problem is on your side or on the servers. Maintenance and incident notices are posted here.',
                    },
                },
                {
                    name: { ko: '패치 노트', en: 'Patch notes' },
                    url: 'https://robertsspaceindustries.com/en/patch-notes',
                    desc: {
                        ko: '새 패치에서 무엇이 바뀌었는지 확인합니다. 패치 직후 게임이 이상하면, 이미 알려진 문제인지부터 여기서 찾아보세요.',
                        en: 'What changed in each patch. If the game behaves oddly right after an update, look here first to see whether it is an already known issue.',
                    },
                    steps: {
                        ko: ['목록에서 지금 플레이하는 버전(LIVE)의 글을 엽니다.', '글 안의 알려진 문제(Known Issues) 부분을 먼저 읽습니다.', '시험 서버(PTU)용 글에는 아직 LIVE에 들어오지 않은 내용이 있을 수 있습니다.', '원문은 영어입니다. 브라우저의 번역 기능을 쓰면 편합니다.'],
                        en: ['Open the note for the version you are playing (LIVE).', 'Read its Known Issues part first.', 'Notes for test builds (PTU) may describe things that are not in LIVE yet.'],
                    },
                },
                {
                    name: { ko: '로드맵', en: 'Roadmap' },
                    url: 'https://robertsspaceindustries.com/roadmap/release-view',
                    desc: {
                        ko: '앞으로의 패치에 무엇이 들어올 예정인지 봅니다. 일정은 자주 바뀌므로 약속이 아니라 계획으로 읽으세요.',
                        en: 'What is planned for upcoming patches. Dates move often, so read it as a plan, not a promise.',
                    },
                },
                {
                    name: { ko: '개발자 글 모음 (Dev Tracker)', en: 'Dev Tracker' },
                    url: 'https://robertsspaceindustries.com/community/devtracker',
                    desc: {
                        ko: '개발자가 공식 포럼에 직접 쓴 글만 모아 보여 줍니다. 떠도는 이야기가 사실인지 확인할 때 좋습니다.',
                        en: 'Only the posts that developers wrote themselves on the official forum. Useful for checking whether something you heard is true.',
                    },
                },
                {
                    name: { ko: '버그 신고 (Issue Council)', en: 'Issue Council' },
                    url: 'https://issue-council.robertsspaceindustries.com/',
                    desc: {
                        ko: '버그를 개발사에 알리는 공식 창구입니다. 같은 버그를 겪은 사람이 많이 확인해 줄수록 눈에 잘 띕니다.',
                        en: 'The official place to report bugs to the developer. The more players confirm the same bug, the more visible it becomes.',
                    },
                    steps: {
                        ko: ['RSI 계정으로 로그인합니다.', '새 글을 쓰기 전에 같은 버그가 이미 있는지 검색합니다.', '있으면 그 글에 "나도 겪었다"는 확인을 보태고, 없으면 새로 신고합니다.', '언제, 어디서, 무엇을 하다가 생겼는지 순서대로 적으면 됩니다. 영어로 쓰는 것이 좋습니다.'],
                        en: ['Sign in with your RSI account.', 'Search for the bug before writing a new report.', 'If it exists, add your confirmation to that report; if not, file a new one.', 'Write when, where and what you were doing, step by step.'],
                    },
                },
                {
                    name: { ko: 'Spectrum (공식 포럼 · 채팅)', en: 'Spectrum (official forum & chat)' },
                    url: 'https://robertsspaceindustries.com/spectrum',
                    desc: {
                        ko: '공식 공지, 패치 토론, 질문 게시판이 있는 곳입니다. 대부분 영어로 이야기합니다.',
                        en: 'Official announcements, patch discussion and question boards.',
                    },
                },
                {
                    name: { ko: 'VOLT 조직 페이지 (RSI)', en: 'VOLT org page (RSI)' },
                    url: 'https://robertsspaceindustries.com/orgs/VOLT',
                    desc: {
                        ko: '게임 안 조직(Org)으로서의 VOLT 페이지입니다. 게임 안에서 VOLT 소속으로 표시되려면 여기서 가입을 신청합니다.',
                        en: 'VOLT as an in-game organisation. Apply here to be shown as a VOLT member in the game.',
                    },
                    volt: { hash: '#join', label: { ko: '가입 순서', en: 'How to join' } },
                },
            ],
        },
        {
            id: 'hangar',
            title: { ko: '격납고 · CCU', en: 'Hangar · CCU' },
            lead: { ko: '실제 돈으로 후원한 함선과 업그레이드를 정리하는 도구입니다. VOLT는 후원(USD) 가격을 다루지 않으므로 이 부분은 아래 사이트에 맡깁니다.', en: 'Tools for organising ships and upgrades you pledged for with real money. VOLT does not handle pledge (USD) prices, so this part is left to the sites below.' },
            items: [
                {
                    name: 'Hangar.Link',
                    url: 'https://hangar.link/',
                    desc: {
                        ko: '내 RSI 격납고에 무엇이 들어 있는지 한 화면에 정리하고, 가진 함선과 CCU를 살펴볼 때 씁니다. 후원 내역이 많아져 헷갈리기 시작했다면 써 볼 만합니다.',
                        en: 'Puts everything in your RSI hangar on one screen so you can review the ships and CCUs you own. Worth a try once your pledges become hard to keep track of.',
                    },
                    steps: {
                        ko: ['격납고 가져오기는 사이트가 안내하는 방법(브라우저 확장 프로그램 등)을 따릅니다.', '가져오기 도구는 RSI 계정 화면을 읽습니다. 설치하기 전에 그 사이트의 안내와 권한을 직접 읽고 판단하세요.', 'RSI 비밀번호는 RSI 공식 사이트에만 입력합니다. VOLT는 RSI 계정 정보를 받지 않습니다.'],
                        en: ['Import your hangar the way the site itself explains (a browser extension, for example).', 'An import tool reads your RSI account pages. Read the site\'s own instructions and permissions before you install anything.', 'Type your RSI password only on the official RSI site. VOLT never asks for RSI account details.'],
                    },
                },
                {
                    name: 'CCU Game',
                    url: 'https://ccugame.app/',
                    desc: {
                        ko: 'CCU를 여러 장 이어 붙이는 "CCU 체인"을 계획할 때 씁니다. 지금 가진 함선에서 목표 함선까지 어떤 순서로 올라가면 덜 드는지 계산해 볼 수 있습니다. 한국어 화면이 있다고 알려져 있습니다(사이트 사정에 따라 바뀔 수 있습니다).',
                        en: 'For planning a "CCU chain", several CCUs applied one after another. It lets you work out which order of upgrades from the ship you own to the ship you want costs less. It is known to offer a Korean interface (this may change).',
                    },
                    steps: {
                        ko: ['출발 함선과 목표 함선을 고릅니다.', '이미 가진 CCU가 있으면 넣습니다(격납고 가져오기는 사이트 안내를 따릅니다).', '사이트가 보여 주는 가격과 세일 정보는 참고용입니다. 결제 전에 RSI 공식 스토어의 실제 가격을 확인하세요.'],
                        en: ['Pick the ship you start from and the ship you want.', 'Add the CCUs you already own (follow the site\'s own import instructions).', 'Prices and sale information on the site are a reference. Check the real price on the official RSI store before paying.'],
                    },
                },
            ],
        },
        {
            id: 'ccu',
            title: { ko: 'CCU · 후원 입문', en: 'CCU & pledges: the basics' },
            lead: { ko: '처음 듣는 분을 위한 짧은 설명입니다.', en: 'A short explanation for newcomers.' },
            guide: [
                {
                    q: { ko: '후원이 무엇인가요?', en: 'What is a pledge?' },
                    a: {
                        ko: 'Star Citizen은 RSI 공식 스토어에서 게임 패키지나 함선을 실제 돈으로 사는 방식으로 개발비를 모읍니다. 이것을 후원(Pledge)이라고 부릅니다. 게임을 하려면 게임 패키지 하나만 있으면 되고, 함선을 더 사는 것은 선택입니다. 게임 안에서 파는 함선은 게임 화폐(aUEC)로도 살 수 있습니다.',
                        en: 'Star Citizen funds its development by selling game packages and ships for real money on the official RSI store. This is called a pledge. One game package is all you need to play; buying more ships is optional. Ships sold inside the game can also be bought with in-game money (aUEC).',
                    },
                },
                {
                    q: { ko: 'CCU가 무엇인가요?', en: 'What is a CCU?' },
                    a: {
                        ko: 'CCU(Cross-Chassis Upgrade)는 후원으로 가진 함선을 더 비싼 함선으로 바꿔 주는 업그레이드권입니다. 두 함선의 가격 차이만 냅니다. 더 싼 함선으로 내리는 것은 안 됩니다.',
                        en: 'A CCU (Cross-Chassis Upgrade) turns a ship you pledged for into a more expensive one. You pay only the price difference. You cannot upgrade down to a cheaper ship.',
                    },
                },
                {
                    q: { ko: 'CCU 체인은 왜 하나요?', en: 'Why build a CCU chain?' },
                    a: {
                        ko: '세일 기간에는 일부 CCU가 평소보다 싸게 나옵니다. 싸게 산 CCU를 여러 장 차례로 적용하면 목표 함선까지 정가보다 적은 돈으로 올라갈 수 있습니다. 대신 계획이 복잡해지므로 계산 도구를 씁니다.',
                        en: 'During sales some CCUs are cheaper than usual. Applying several cheap CCUs in a row can take you to the ship you want for less than its normal price. The planning gets complicated, which is why people use a planner.',
                    },
                },
                {
                    q: { ko: 'VOLT에서는 무엇을 볼 수 있나요?', en: 'What does VOLT show?' },
                    a: {
                        ko: 'VOLT는 후원(USD) 가격을 보여 주지 않습니다. 함선DB에는 게임 안 가격(aUEC)과 게임 안 구매처만 있습니다. 후원 가격과 세일은 RSI 공식 스토어에서 확인하세요.',
                        en: 'VOLT shows no pledge (USD) prices. The Ship DB lists only in-game prices (aUEC) and in-game shops. For pledge prices and sales, check the official RSI store.',
                    },
                    volt: { hash: '#ships', label: { ko: '함선DB (게임 안 가격)', en: 'Ship DB (in-game prices)' } },
                },
                {
                    q: { ko: '어디서 계획하나요?', en: 'Where do I plan?' },
                    a: {
                        ko: '위의 "격납고 · CCU" 묶음에 있는 Hangar.Link와 CCU Game에서 계획합니다. 결제는 RSI 공식 스토어에서만 하세요. 계정이나 함선을 개인끼리 현금으로 사고파는 거래는 사기 위험이 크고, VOLT에서는 금지합니다.',
                        en: 'Plan with Hangar.Link and CCU Game in the "Hangar · CCU" group above. Pay only on the official RSI store. Buying or selling accounts and ships for cash between players carries a high risk of fraud and is not allowed in VOLT.',
                    },
                },
            ],
        },
        {
            id: 'maps',
            title: { ko: '함선 내부 · 지도 · 장비', en: 'Ship interiors · maps · gear' },
            items: [
                {
                    name: 'ADI Ship Maps',
                    url: 'https://maps.adi.sc/',
                    desc: {
                        ko: '큰 함선 안에서 길을 잃을 때 봅니다. 함교, 엔진실, 격납고가 몇 층 어디에 있는지 층별 지도로 확인할 수 있어, 함대 작전 전에 미리 봐 두면 좋습니다.',
                        en: 'For when you get lost inside a large ship. Deck-by-deck maps show where the bridge, engineering and hangars are, which is handy to study before a fleet operation.',
                    },
                },
                {
                    name: 'Loot Verse',
                    url: 'https://loot-verse.com/',
                    desc: {
                        ko: '특정 무기나 방어구가 어느 장소의 상자에서 나오는지 찾을 때 씁니다. 상점에서 팔지 않는 장비를 구하러 가기 전에 확인하세요.',
                        en: 'For finding which locations and containers can hold a particular weapon or armour piece. Check it before you go hunting for gear that no shop sells.',
                    },
                    volt: { hash: '#gear', label: { ko: '개인 장비 (성능 · 판매처)', en: 'Personal gear (stats · shops)' } },
                },
                {
                    name: 'Style Citizen',
                    url: 'https://style-citizen.com/',
                    desc: {
                        ko: '옷과 방어구를 3D 캐릭터에 미리 입혀 보는 도구입니다. 사기 전에 조합이 어울리는지 보고 싶을 때 씁니다. VOLT에는 3D 미리 보기가 없습니다.',
                        en: 'Try clothes and armour on a 3D character before you buy, to see whether a combination works. VOLT has no 3D preview.',
                    },
                },
            ],
        },
        {
            id: 'trade',
            title: { ko: '무역 · 시세', en: 'Trade · prices' },
            items: [
                {
                    name: 'UEX',
                    url: 'https://uexcorp.space/',
                    desc: {
                        ko: 'VOLT의 시세와 무역 경로가 쓰는 가격 보고의 출처입니다. 게임에서 본 가격이 다르면 UEX에 직접 보고할 수 있고, 플레이어끼리 물건을 사고파는 장터도 있습니다.',
                        en: 'The source of the price reports behind VOLT\'s prices and trade routes. If a price you saw in the game is different, you can report it to UEX yourself. It also has a marketplace where players trade items with each other.',
                    },
                    steps: {
                        ko: ['가격 보고에는 UEX 계정이 필요합니다.', '게임 안 거래 단말기에 보이는 가격을 그대로 올립니다.', '보고가 받아들여지면 VOLT 시세에도 다음 갱신 때 반영됩니다.'],
                        en: ['Reporting a price needs a UEX account.', 'Submit the price exactly as the in-game trade terminal shows it.', 'Once a report is accepted, VOLT picks it up at its next refresh.'],
                    },
                    volt: { hash: '#market', label: { ko: '시세', en: 'Prices' } },
                },
                {
                    name: 'SC Trade Tools',
                    url: 'https://sc-trade.tools/',
                    desc: {
                        ko: '다른 방식으로 계산한 무역 경로를 VOLT 결과와 비교해 보고 싶을 때 씁니다. 두 곳의 추천이 같으면 더 믿을 만합니다.',
                        en: 'For comparing trade routes calculated a different way with VOLT\'s results. When both suggest the same run, it is a safer bet.',
                    },
                    volt: { hash: '#routes', label: { ko: '무역 경로', en: 'Trade routes' } },
                },
                {
                    name: 'sc-cargo.space',
                    url: 'https://sc-cargo.space/',
                    desc: {
                        ko: '함선 화물칸의 칸 배치를 그림으로 보고 싶을 때 씁니다. 큰 상자를 어떻게 놓을지 미리 그려 볼 수 있습니다. VOLT에는 화물칸 그림이 없습니다.',
                        en: 'For seeing a ship\'s cargo grid as a picture and working out where large containers go. VOLT has no picture of the hold.',
                    },
                    volt: { hash: '#market?tab=ships', label: { ko: '화물 함선 고르기', en: 'Choose a cargo ship' } },
                },
            ],
        },
        {
            id: 'wiki',
            title: { ko: '위키 · 수치 표 · 계산기', en: 'Wiki · tables · calculators' },
            items: [
                {
                    name: 'Star Citizen Wiki',
                    url: 'https://starcitizen.tools/',
                    desc: {
                        ko: '세계관, 역사, 제조사와 함선의 배경 이야기를 읽을 때 씁니다. VOLT는 수치와 가격을, 위키는 이야기를 다룹니다. 영어 위키입니다.',
                        en: 'For reading the lore: history, manufacturers and the stories behind ships. VOLT covers numbers and prices; the wiki covers the story.',
                    },
                },
                {
                    name: 'SPViewer',
                    url: 'https://www.spviewer.eu/',
                    desc: {
                        ko: '함선의 비행 수치(속도, 가속, 선회)를 표로 깊게 비교할 때 씁니다. 전투기를 고르면서 조종 감각 차이를 숫자로 보고 싶을 때 좋습니다.',
                        en: 'For comparing flight figures (speed, acceleration, turn rates) in depth. Good when choosing a fighter and you want to see the handling difference in numbers.',
                    },
                    volt: { hash: '#ships', label: { ko: '함선DB', en: 'Ship DB' } },
                },
                {
                    name: 'SCMDB',
                    url: 'https://scmdb.net/',
                    desc: {
                        ko: '임무, 제작, 채광 자료를 다른 방식으로 정리한 사이트입니다. VOLT에서 찾지 못한 임무나 설계도가 있을 때 한 번 더 확인해 보세요.',
                        en: 'Mission, crafting and mining data organised a different way. A second place to look when VOLT does not have the mission or blueprint you are after.',
                    },
                    volt: { hash: '#missions', label: { ko: '임무', en: 'Missions' } },
                },
                {
                    name: 'SCMINER',
                    url: 'https://scminer.rocks/',
                    desc: {
                        ko: '채광 계산과 기록을 돕는 사이트입니다. 이 바위를 내 레이저로 깰 수 있을지 미리 따져 보거나, 맡겨 둔 정제 작업이 언제 끝나는지 적어 둘 때 씁니다. 광석이 나오는 곳은 VOLT 채광 화면에서 찾으세요.',
                        en: 'A site for mining sums and record-keeping: checking whether your laser can crack a rock, or noting when a refinery job you left will finish. To find where an ore is found, use VOLT\'s Mining screen.',
                    },
                    volt: { hash: '#mining', label: { ko: '채광', en: 'Mining' } },
                },
            ],
        },
    ];

    function externalLink(item) {
        // 이름 + ↗ (장식). 새 탭임은 화면 낭독기에 글자로 알린다.
        return el('a', { class: 'links-name', href: item.url, target: '_blank', rel: 'noopener noreferrer' },
            el('span', { class: 'links-name-text' }, pick(item.name)),
            el('span', { class: 'links-ext', 'aria-hidden': 'true' }, '↗'),
            el('span', { class: 'visually-hidden' }, ` (${t('newTab')})`));
    }

    function voltLink(volt) {
        if (!volt) return null;
        return el('p', { class: 'links-volt' }, `${t('inVolt')}: `, el('a', { href: volt.hash }, pick(volt.label)));
    }

    function card(item, official) {
        const steps = pick(item.steps);
        return el('li', { class: 'links-card v-card' },
            el('div', { class: 'links-card-head' },
                el('h4', { class: 'links-card-title' }, externalLink(item)),
                el('span', { class: 'v-tag links-kind' }, t(official ? 'official' : 'community'))),
            el('p', { class: 'links-desc' }, pick(item.desc)),
            Array.isArray(steps) && steps.length ? el('details', { class: 'links-howto' },
                el('summary', null, t('howto')),
                el('ol', null, steps.map((step) => el('li', null, step)))) : null,
            voltLink(item.volt));
    }

    function guideBlock(group) {
        return el('dl', { class: 'links-guide v-card' }, group.guide.map((row) => el('div', { class: 'links-guide-row' },
            el('dt', null, pick(row.q)),
            el('dd', null, el('p', null, pick(row.a)), voltLink(row.volt)))));
    }

    function groupSection(group) {
        const headingId = `links-g-${group.id}`;
        return el('section', { class: 'links-group', 'data-links-group': group.id, 'aria-labelledby': headingId },
            el('h3', { id: headingId, tabindex: '-1' }, pick(group.title)),
            group.lead ? el('p', { class: 'links-lead' }, pick(group.lead)) : null,
            group.guide ? guideBlock(group) : el('ul', { class: 'links-list' }, group.items.map((item) => card(item, group.id === 'official'))));
    }

    const mount = () => document.getElementById('links-app');

    function render() {
        const root = mount();
        if (!root) return;
        root.replaceChildren(
            el('div', { class: 'links-notice' },
                el('p', null, t('notice')),
                el('p', { class: 'links-checked' }, t('checked'))),
            el('nav', { class: 'links-jump', 'aria-label': t('jump') },
                GROUPS.map((group) => el('a', { class: 'v-chip', href: H.buildHash('links', { g: group.id }) }, pick(group.title)))),
            ...GROUPS.map(groupSection));
    }

    // #links?g=<묶음> 이면 그 묶음 제목으로 간다. 모르는 값은 무시한다.
    let pendingJump = 0;
    function followHash() {
        const id = H.readHash('links').g;
        if (!id || !GROUPS.some((group) => group.id === id)) return;
        window.clearTimeout(pendingJump);
        // 화면 전환이 맨 위로 올리는 일을 끝낸 다음에 옮긴다.
        pendingJump = window.setTimeout(() => {
            const heading = document.getElementById(`links-g-${id}`);
            if (!heading || !document.getElementById('links')?.classList.contains('active')) return;
            const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            heading.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
            heading.focus({ preventScroll: true });
        }, 80);
    }

    render();
    followHash();
    window.addEventListener('hashchange', followHash);
    window.VOLT_I18N?.onChange?.(() => { render(); });

    window.VOLT_LINKS = { render, groups: () => GROUPS.map((group) => group.id) };
})();
