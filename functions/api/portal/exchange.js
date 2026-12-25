import { handlePortalApi } from '../../_shared/portal-sso.js';
export function onRequest({request,env}) { return handlePortalApi(request,env,'exchange'); }
