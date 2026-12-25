import { continuePortal } from '../../_shared/portal-sso.js';
export function onRequestGet({request,env}) { return continuePortal(request,env); }
