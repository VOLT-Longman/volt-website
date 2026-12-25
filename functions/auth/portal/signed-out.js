import { completePortalLogout } from '../../_shared/portal-sso.js';
export function onRequestGet({request,env}) { return completePortalLogout(request,env); }
