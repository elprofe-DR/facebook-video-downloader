// facebook-video-downloader - Cloudflare Worker
// Extracts hd/sd URLs from public Facebook videos/reels.
// Strategies: cookie warm-up, embed plugin, video embed, watch (desktop),
// reel, mobile/Android watch, mbasic, original URL, then GraphQL with
// lsd/fb_dtsg tokens scraped from a fetched page. ?debug=1 adds attempts.
const DESKTOP_UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MOBILE_UA="Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const ANDROID_UA="Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.39 Mobile Safari/537.36";
function json(o,s=200){return new Response(JSON.stringify(o),{status:s,headers:{"content-type":"application/json; charset=utf-8","access-control-allow-origin":"*","cache-control":"no-store"}})}
function clean(s){if(!s)return null;try{s=JSON.parse('"'+s.replace(/"/g,'\\"')+'"')}catch(e){}return s.replace(/\\\//g,"/").replace(/&amp;/g,"&").replace(/\\u0025/g,"%").replace(/\\u0026/g,"&").trim()||null}
function pick(html,keys){for(const k of keys){const m=html.match(new RegExp('"'+k+'"\\s*:\\s*"([^"]+)"'));if(m){const v=clean(m[1]);if(v&&v.startsWith("http"))return v}}return null}
function extract(html){
let hd=pick(html,["browser_native_hd_url","playable_url_quality_hd","hd_src_no_ratelimit","hd_src","hd_url"]);
let sd=pick(html,["browser_native_sd_url","playable_url","sd_src_no_ratelimit","sd_src","sd_url"]);
if(!hd&&!sd){const uniq=[...new Set([...html.matchAll(/https?:\\?\/\\?\/[^"'\\s<>]+?\.mp4[^"'\\s<>]*/g)].map(m=>clean(m[0])).filter(Boolean))];
if(uniq.length>1)return{hd:uniq[0],sd:uniq[1]};if(uniq.length)sd=uniq[0]}
const t=html.match(/property="og:title" content="([^"]+)"/)||html.match(/<title[^>]*>([^<]+)<\/title>/i);
return{hd,sd,title:t?clean(t[1]):null}}
function headers(ua,cookie,referer){const h={"User-Agent":ua,"Accept":"text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8","Accept-Language":"en-US,en;q=0.9","Cache-Control":"no-cache","Pragma":"no-cache","Upgrade-Insecure-Requests":"1","Sec-Fetch-Dest":"document","Sec-Fetch-Mode":"navigate","Sec-Fetch-Site":referer?"same-origin":"none","Sec-Fetch-User":"?1"};
if(ua===DESKTOP_UA){h["sec-ch-ua"]='"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"';h["sec-ch-ua-mobile"]="?0";h["sec-ch-ua-platform"]='"Windows"'}
if(cookie)h.Cookie=cookie;if(referer)h.Referer=referer;return h}
async function getCookies(){try{
const r=await fetch("https://www.facebook.com/",{headers:headers(DESKTOP_UA,"locale=en_US; wd=1280x800"),redirect:"manual",signal:AbortSignal.timeout(8000)});
const raw=r.headers.getSetCookie?r.headers.getSetCookie():[r.headers.get("set-cookie")].filter(Boolean);
const jar={locale:"en_US",wd:"1280x800"};
for(const c of raw){const p=c.split(";")[0];const i=p.indexOf("=");if(i>0)jar[p.slice(0,i).trim()]=p.slice(i+1).trim()}
await r.text().catch(()=>"");
return Object.entries(jar).map(([k,v])=>k+"="+v).join("; ")}catch(e){return "locale=en_US; wd=1280x800"}}
async function attempt(name,url,ua,cookie,referer,attempts,opts={}){try{
const r=await fetch(url,{method:opts.method||"GET",body:opts.body,headers:{...headers(ua,cookie,referer),...(opts.headers||{})},redirect:"follow",signal:AbortSignal.timeout(12000)});
const html=await r.text();const ex=extract(html);
attempts.push({name,status:r.status,finalUrl:r.url.slice(0,180),bytes:html.length,markers:["browser_native_hd_url","playable_url","hd_src","sd_src","login","checkpoint","captcha","__bbox","LSD","fb_dtsg"].filter(k=>html.includes(k)),found:{hd:!!ex.hd,sd:!!ex.sd}});
return{html,ex}}catch(e){attempts.push({name,error:String(e&&e.message||e)});return{html:"",ex:{}}}}
async function graphql(id,html,cookie,attempts){
const lsd=(html.match(/"LSD",\[\],\{"token":"([^"]+)"/)||[])[1];
const dtsg=(html.match(/"fb_dtsg","([^"]+)"/)||html.match(/name="fb_dtsg" value="([^"]+)"/)||[])[1];
if(!lsd&&!dtsg){attempts.push({name:"graphql",skipped:"no lsd/fb_dtsg token in fetched page"});return{ex:{}}}
const body=new URLSearchParams({av:"0",__a:"1",__comet_req:"15",fb_dtsg:dtsg||"",lsd:lsd||"",fb_api_caller_class:"RelayModern",fb_api_req_friendly_name:"CometVideoPlayerQuery",variables:JSON.stringify({videoID:id,video_id:id}),doc_id:"5279476072113229"});
return attempt("graphql","https://www.facebook.com/api/graphql/",DESKTOP_UA,cookie,"https://www.facebook.com/",attempts,{method:"POST",body,headers:{"Content-Type":"application/x-www-form-urlencoded","X-FB-Friendly-Name":"CometVideoPlayerQuery","X-FB-LSD":lsd||"","Sec-Fetch-Dest":"empty","Sec-Fetch-Mode":"cors"}})}
export default{async fetch(req){
const u=new URL(req.url);const target=u.searchParams.get("url")||u.searchParams.get("link")||"";
if(req.method==="OPTIONS")return new Response(null,{headers:{"access-control-allow-origin":"*","access-control-allow-methods":"GET,OPTIONS"}});
if(!target)return json({error:"Missing url parameter. Example: ?url=https://www.facebook.com/reel/816216794492212"},400);
let parsed;try{parsed=new URL(target)}catch(e){return json({error:"Invalid link"},400)}
if(!/(^|\.)(facebook\.com|fb\.watch|fb\.com)$/.test(parsed.hostname))return json({error:"Invalid link"},400);
const id=(target.match(/(?:reel|videos?|watch)[/?=&v]*(\d{8,})/)||target.match(/(\d{10,})/)||[])[1];
const attempts=[];const cookie=await getCookies();let best={};let lastHtml="";
const steps=id?[
["embed-plugin","https://www.facebook.com/plugins/video.php?href="+encodeURIComponent("https://www.facebook.com/reel/"+id)+"&show_text=false&width=720",DESKTOP_UA,"https://www.facebook.com/"],
["video-embed","https://www.facebook.com/video/embed?video_id="+id,DESKTOP_UA,"https://www.facebook.com/"],
["watch-desktop","https://www.facebook.com/watch/?v="+id,DESKTOP_UA,"https://www.facebook.com/"],
["reel-desktop","https://www.facebook.com/reel/"+id,DESKTOP_UA,"https://www.facebook.com/"],
["watch-mobile","https://m.facebook.com/watch?v="+id,MOBILE_UA,"https://m.facebook.com/"],
["watch-android","https://m.facebook.com/watch/?v="+id,ANDROID_UA,"https://m.facebook.com/"],
["mbasic","https://mbasic.facebook.com/watch?v="+id,MOBILE_UA,"https://mbasic.facebook.com/"],
["original",target,DESKTOP_UA,"https://www.facebook.com/"]
]:[["original",target,DESKTOP_UA,"https://www.facebook.com/"],["embed-plugin","https://www.facebook.com/plugins/video.php?href="+encodeURIComponent(target)+"&show_text=false",DESKTOP_UA,"https://www.facebook.com/"]];
for(const[name,url,ua,ref]of steps){const r=await attempt(name,url,ua,cookie,ref,attempts);lastHtml=r.html||lastHtml;
if(r.ex.hd&&!best.hd)best.hd=r.ex.hd;if(r.ex.sd&&!best.sd)best.sd=r.ex.sd;if(r.ex.title&&!best.title)best.title=r.ex.title;
if(best.hd&&best.sd)break}
if(id&&!best.hd){const g=await graphql(id,lastHtml,cookie,attempts);if(g.ex.hd)best.hd=g.ex.hd;if(g.ex.sd&&!best.sd)best.sd=g.ex.sd}
if(best.hd||best.sd)return json({hd:best.hd||best.sd,sd:best.sd||best.hd,title:best.title||null,video_id:id||null,...(u.searchParams.get("debug")?{attempts}:{})});
return json({error:"Could not extract hd/sd. Facebook may require login for this video from Cloudflare IPs, or the video is not public.",video_id:id||null,attempts},502)}}
