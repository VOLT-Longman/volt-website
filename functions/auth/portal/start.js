import { startPortal } from '../../_shared/portal-sso.js';
export function onRequestGet({request,env}) { return startPortal(request,env); }
