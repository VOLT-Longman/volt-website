import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {onRequestGet} from '../../functions/api/discord-stats.js';

const canonical='https://discord.gg/volt-starcitizen';
const old=['volt','starcitizen'].join('');
test('all public community invite sources use the canonical invite without changing other Discord paths',()=>{
  for(const file of ['index.html','data/volt-data.js','js/community-access.js','js/fleet-ships.js','js/mypage.js','.well-known/security.txt','README.md']){
    const source=readFileSync(new URL('../../'+file,import.meta.url),'utf8');
    const invites=[...source.matchAll(/https:\/\/discord\.gg\/[A-Za-z0-9-]+/g)].map(m=>m[0]);
    assert.ok(invites.length,file);
    assert.ok(invites.every(v=>v===canonical),file);
    assert.doesNotMatch(source,new RegExp(old));
  }
  const dataset=JSON.parse(readFileSync(new URL('../../data/ai/site.json',import.meta.url),'utf8'));
  assert.equal(dataset.links.discord,canonical);
});

test('Discord statistics use the new default invite and preserve explicit override', async t=>{
  const oldFetch=globalThis.fetch,oldCaches=globalThis.caches,urls=[];
  t.after(()=>{globalThis.fetch=oldFetch;if(oldCaches===undefined)delete globalThis.caches;else globalThis.caches=oldCaches;});
  globalThis.caches={default:{match:async()=>undefined,put:async()=>{}}};
  globalThis.fetch=async url=>{urls.push(String(url));return Response.json({approximate_member_count:12,approximate_presence_count:3});};
  for(const env of [{},{DISCORD_INVITE_CODE:' '},{DISCORD_INVITE_CODE:'explicit-read-invite'}]){
    const r=await onRequestGet({request:new Request('https://www.volt-fleet.com/api/discord-stats'),env,waitUntil:()=>{}});
    assert.equal(r.status,200);assert.equal((await r.json()).memberCount,12);
  }
  assert.deepEqual(urls,['https://discord.com/api/v10/invites/volt-starcitizen?with_counts=true','https://discord.com/api/v10/invites/volt-starcitizen?with_counts=true','https://discord.com/api/v10/invites/explicit-read-invite?with_counts=true']);
});
