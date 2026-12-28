// Exact same bounded trial descriptor on both services. No subject in this value.
export function trial(env) {
  const edge=env.VOLT_CONNECTED_PREVIEW!==undefined;
  if(edge&&env.VOLT_AUTH_PILOT!==undefined)return null;
  const value=edge?env.VOLT_CONNECTED_PREVIEW:env.VOLT_AUTH_PILOT;
  if(typeof value!=='string')return null;
  const m=/^([a-f0-9]{32}):([0-9]{13}):([0-9]{13})$/.exec(value);
  if(!m || env.VOLT_NATIVE!==undefined || env.VOLT_PORTAL_READS!==undefined)return null;
  const start=Number(m[2]), end=Number(m[3]);
  if(end<=start||end-start>900000)return null;
  const tag=(edge?'cf94:':'')+value;
  return {tag,edge,start,end,prefix:'pilot:'+tag+':',active:()=>Date.now()>=start&&Date.now()<end};
}
export const proofMessage=(p,state,challenge)=>['volt-auth-pilot-v1',p.tag,state,challenge].join('\n');
