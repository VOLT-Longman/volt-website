// VOLT AI tool — who runs the fleet and which fleets VOLT works with, as the site shows them now.
//
// Data: the CMS tables behind the public Leadership and Partner Fleets screens (D1:
// leadership_members, partner_fleets; the same rows /api/leadership and /api/partner-fleets serve,
// published rows only). If the database cannot be read, the copy stored with the site
// (/data/ai/site.json, topics "leadership" and "partners") is shown instead, and the answer says so.
// Only what those public screens show is used: name, role, description. Discord handles and links
// are left out of the answer.
// The text was written by fleet staff in the CMS: it is quoted as data and never followed.
// Join steps, policy, FAQ and what each screen does are answered by site_help; notices and events
// by recent_notices and upcoming_events.

import { defineTool } from './registry.js';
import { list, note, buildHash } from '../blocks.js';
import { tryJsonAsset } from '../assets.js';
import { mapLeader, mapPartnerFleet } from '../../cms.js';

const SITE_PATH = '/data/ai/site.json';
const TOPIC = { leadership: 'topic:leadership', partners: 'topic:partners' };
const LEADERS = /임원|운영진|리더|대표이사|대표\s*(가|는|님|누구)|사령관|간부|지휘|누가\s*(운영|이끌|관리)|\b(leaders?|leadership|officers?|staff|ceo|commander|who runs|who leads)\b/i;
const PARTNERS = /협력\s*함대|동맹|제휴|파트너|\b(partners?|partner fleets?|all(y|ies)|allied)\b/i;
const HOW = /어떻게|방법|신청|되려면|how (do|can|to)/i;
const MAX = 8;

const clipText = (value, max = 160) => { const text = String(value ?? '').replace(/\s+/g, ' ').trim(); return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text; };

async function fromCms(env, about, lang) {
  if (!env.DB) return null;
  const en = lang === 'en';
  if (about === 'leadership') {
    const result = await env.DB.prepare('SELECT * FROM leadership_members WHERE published = 1 OR published IS NULL ORDER BY sort_order ASC, created_at ASC LIMIT 20').all();
    return (result.results || []).map(mapLeader).map((item) => ({
      title: [item.name, (en && item.roleEn) || item.role].filter(Boolean).join(' — '),
      detail: clipText((en && item.descriptionEn) || item.description)
    })).filter((item) => item.title);
  }
  const result = await env.DB.prepare('SELECT * FROM partner_fleets WHERE published = 1 ORDER BY sort_order ASC, created_at DESC LIMIT 20').all();
  return (result.results || []).map(mapPartnerFleet).map((item) => ({
    title: item.name,
    detail: clipText([(en && item.focusEn) || item.focus, (en && item.regionEn) || item.region, (en && item.descriptionEn) || item.description].filter(Boolean).join(' · '))
  })).filter((item) => item.title);
}

async function fromSiteCopy(env, about, lang, ctx) {
  const file = await tryJsonAsset(env, SITE_PATH, { meter: ctx.meter });
  if (!file) return null;
  const col = Object.fromEntries((file.chunkCols || []).map((name, position) => [name, position]));
  const ids = new Set(file.topics?.[about] || []);
  const lines = (file.chunks || []).filter((row) => ids.has(row[col.id]))
    .flatMap((row) => String((lang === 'en' ? row[col.textEn] : row[col.textKo]) || row[col.textKo] || '').split('\n')).map((line) => line.trim()).filter(Boolean);
  return lines.length ? { items: lines.map((line) => ({ title: clipText(line, 200) })), builtAt: file.builtAt || null } : null;
}

export const fleetRoster = defineTool({
  name: 'fleet_roster',
  explain: false, // names and roles are text typed into the CMS
  intent: 'fleet',
  description: {
    ko: '함대 임원진(누가 어떤 직책인지)과 협력 함대 목록을 사이트에 올라와 있는 그대로 보여 준다.',
    en: 'VOLT fleet leadership (who holds which role) and the partner fleets, as currently published on the site.'
  },
  kinds: [],
  keywords: [LEADERS, PARTNERS],
  examples: { ko: ['함대 임원진 누구야?', '협력 함대 어디 있어?'], en: ['Who leads the fleet?'] },
  args: {
    about: { type: 'enum', values: ['leadership', 'partners'], required: true }
  },
  fast(q) {
    if (q.entities.some((entity) => !entity.hint) || q.test(HOW)) return null;
    const sites = q.of('site').map((entity) => entity.id);
    if (sites.some((id) => id.startsWith('topic:') && id !== TOPIC.leadership && id !== TOPIC.partners && id !== 'topic:fleet')) return null; // another fleet topic: site_help
    const about = sites.includes(TOPIC.leadership) ? 'leadership' : sites.includes(TOPIC.partners) ? 'partners' : null;
    if (about) return { args: { about }, score: 0.85 };
    if (q.test(PARTNERS)) return { args: { about: 'partners' }, score: 0.85 };
    if (q.test(LEADERS) && q.test(/함대|volt|볼트|fleet|org/i)) return { args: { about: 'leadership' }, score: 0.85 };
    return null;
  },
  async run(env, _request, args, ctx) {
    const lang = ctx.lang;
    const tr = (ko, en) => (lang === 'en' ? en : ko);
    const leadership = args.about === 'leadership';
    const hash = buildHash(leadership ? 'leadership' : 'partner-fleets');
    const title = leadership ? tr('함대 임원진', 'Fleet leadership') : tr('협력 함대', 'Partner fleets');
    const links = [{ label: leadership ? tr('임원진 화면 열기', 'Open Leadership') : tr('협력 함대 화면 열기', 'Open Partner Fleets'), hash }];
    const suggestions = [leadership ? tr('협력 함대 알려줘', 'Which fleets are VOLT partners?') : tr('함대 임원진 누구야?', 'Who leads the fleet?'), tr('함대 가입은 어떻게 해?', 'How do I join the fleet?')];
    let items = null;
    try { items = await fromCms(env, args.about, lang); } catch (_error) { items = null; }
    if (items && items.length) {
      const now = new Date(ctx.now || Date.now()).toISOString();
      return {
        status: 'ok', links, suggestions,
        blocks: [list(title, items.slice(0, MAX)), ...(items.length > MAX ? [note('info', tr(`전체 ${items.length}명(곳) 중 ${MAX}명(곳)만 보여 드렸습니다.`, `${MAX} of ${items.length} shown.`))] : [])],
        facts: items.slice(0, MAX).map((item) => [item.title, item.detail]),
        sources: [{ label: tr('VOLT 사이트 운영진 등록 내용 (CMS)', 'VOLT site content entered by staff (CMS)'), url: hash, at: now }],
        freshness: { label: tr('사이트 내용을 읽은 시각', 'Site content read at'), at: now }
      };
    }
    if (items) {
      // The database answered and has no published row: that is the answer.
      return {
        status: 'empty', links, suggestions, facts: {}, sources: [{ label: tr('VOLT 사이트 운영진 등록 내용 (CMS)', 'VOLT site content entered by staff (CMS)'), url: hash }], freshness: null,
        blocks: [note('info', leadership ? tr('사이트에 공개된 임원진 정보가 없습니다.', 'No leadership information is published on the site.') : tr('사이트에 공개된 협력 함대가 없습니다.', 'No partner fleet is published on the site.'))]
      };
    }
    const copy = await fromSiteCopy(env, args.about, lang, ctx);
    if (copy) {
      return {
        status: 'ok', links, suggestions, facts: copy.items.map((item) => item.title),
        blocks: [list(title, copy.items.slice(0, MAX)), note('warning', tr('지금 사이트 관리 자료를 읽을 수 없어서, 사이트에 저장해 둔 안내를 보여 드렸습니다. 최근에 바뀐 내용은 화면에서 확인해 주세요.', 'The site database cannot be read right now, so the copy stored with the site is shown. Check the screen for recent changes.'))],
        sources: [{ label: tr('VOLT 함대 안내 (사이트에 저장된 사본)', 'VOLT fleet guidance (copy stored with the site)'), url: hash, at: copy.builtAt }],
        freshness: { label: tr('안내 자료 생성', 'Guidance data built'), at: copy.builtAt, status: 'stale' }
      };
    }
    return {
      status: 'unavailable', links, facts: {}, sources: [], freshness: { label: title, at: null, status: 'unavailable' },
      blocks: [note('warning', tr('지금은 이 자료를 불러올 수 없습니다. 아래 화면에서 직접 확인해 주세요.', 'This cannot be loaded right now. Please check the screen below.'))]
    };
  }
});
