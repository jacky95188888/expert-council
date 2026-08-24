/**
 * expert-council Worker compatibility/security patch.
 * Merge these helpers into the expanded seven-stage Worker.
 * Required bindings: ANTHROPIC_KEY; optional USAGE KV.
 */
const FRONTEND_ORIGIN="https://jacky95188888.github.io";
const ROUTES=new Set(["/","/opinions","/collect","/deepdive","/review","/execute","/content","/summary","/finalize","/vision-stats","/vision-reply","/algo","/monitor-config","/monitor-subscribe","/monitor-notes"]);

export function corsHeaders(request){
  const origin=request.headers.get("Origin")||"";
  return {
    "Access-Control-Allow-Origin":origin===FRONTEND_ORIGIN?origin:FRONTEND_ORIGIN,
    "Access-Control-Allow-Methods":"POST, OPTIONS",
    "Access-Control-Allow-Headers":"Content-Type",
    "Access-Control-Max-Age":"86400",
    "Vary":"Origin",
    "Cache-Control":"no-store"
  };
}
export function assertRequest(request,url){
  if(!ROUTES.has(url.pathname)) throw Object.assign(new Error("NOT_FOUND"),{status:404});
  const origin=request.headers.get("Origin");
  if(origin&&origin!==FRONTEND_ORIGIN) throw Object.assign(new Error("ORIGIN_DENIED"),{status:403});
  const len=Number(request.headers.get("content-length")||0);
  if(len>6_000_000) throw Object.assign(new Error("REQUEST_TOO_LARGE"),{status:413});
}
export async function enforceUsage(env,body){
  if(!env.USAGE) return;
  const id=String(body.deviceId||"").replace(/[^a-zA-Z0-9_-]/g,"").slice(0,80);
  if(!id) throw Object.assign(new Error("DEVICE_ID_REQUIRED"),{status:400});
  const day=new Date().toISOString().slice(0,10);
  const key=`usage:${day}:${id}`;
  const used=Number(await env.USAGE.get(key)||0);
  const limit=Math.max(1,Math.min(50,Number(env.DAILY_LIMIT||10)));
  if(used>=limit) throw Object.assign(new Error("DAILY_LIMIT"),{status:429});
  await env.USAGE.put(key,String(used+1),{expirationTtl:172800});
}
export async function legacyRoot(env,body){
  if(!body.system||!Array.isArray(body.messages)) return null;
  await enforceUsage(env,body);
  const system=String(body.system).slice(0,12000);
  const messages=body.messages.slice(0,8).map(m=>({
    role:m&&m.role==="assistant"?"assistant":"user",
    content:String(m&&m.content||"").slice(0,20000)
  }));
  const resp=await fetch("https://api.anthropic.com/v1/messages",{
    method:"POST",
    headers:{"Content-Type":"application/json","x-api-key":env.ANTHROPIC_KEY,"anthropic-version":"2023-06-01"},
    body:JSON.stringify({model:"claude-sonnet-4-6",max_tokens:800,system,messages})
  });
  const text=await resp.text();
  return new Response(text,{status:resp.status,headers:{"Content-Type":"application/json"}});
}
export function validateMonitorUrl(raw){
  let u; try{u=new URL(raw);}catch{throw new Error("INVALID_URL");}
  if(u.protocol!=="https:") throw new Error("HTTPS_ONLY");
  const h=u.hostname.toLowerCase();
  if(h==="localhost"||h.endsWith(".local")||h==="0.0.0.0"||h==="::1"||
     /^(10|127|169\.254|192\.168)\./.test(h)||/^172\.(1[6-9]|2\d|3[01])\./.test(h))
    throw new Error("PRIVATE_ADDRESS_DENIED");
  return u.toString();
}

/*
Integration order inside fetch():
1. const headers=corsHeaders(request)
2. handle OPTIONS
3. assertRequest(request,url)
4. parse JSON
5. if(url.pathname==="/"){ const r=await legacyRoot(env,body); if(r) return r; }
6. continue existing seven-stage routes
7. use validateMonitorUrl() before saving/fetching monitor URLs
8. return 404 for unmatched routes, never fall through to /opinions
*/
