import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {blank} from './public/core.mjs';
import {allowedPath,synchronize,validateDate,validateArchive,validateSettings} from './public/sync.mjs';
import {parseTokenResponse} from './garmin-auth.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
const dataDir=path.join(root,'data'),dataFile=path.join(dataDir,'archive.json');
await fs.mkdir(dataDir,{recursive:true});
async function config(){const t=await fs.readFile(path.join(root,'.env'),'utf8').catch(()=>'');return Object.fromEntries(t.split(/\r?\n/).filter(l=>/^[A-Z_]+=/.test(l)).map(l=>{const i=l.indexOf('=');return [l.slice(0,i),l.slice(i+1).trim().replace(/^['"]|['"]$/g,'')]}))}
let db;try{db=JSON.parse(await fs.readFile(dataFile,'utf8'))}catch{db=blank();db.settings.startDate=(await config()).IMPORT_START_DATE||'2000-01-01'}
let saving=Promise.resolve();function save(value){const json=JSON.stringify(value);saving=saving.catch(()=>{}).then(async()=>{await fs.writeFile(dataFile+'.tmp',json,{mode:0o600});await fs.rename(dataFile+'.tmp',dataFile)});return saving}
let token=null,tokenKey=null,tokenUntil=0,status={running:false,label:'Bereit'},stop=false;
async function accessToken(force=false){const c=await config();const key=c.GARMIN_API_KEY;if(!key)throw Object.assign(Error('Trage deinen Garmin-Key in die .env-Datei ein.'),{status:401});if(!force&&token&&tokenKey===key&&Date.now()<tokenUntil)return token;
 const r=await fetch('https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token',{method:'POST',headers:{Authorization:'ApiKey '+key},signal:AbortSignal.timeout(30000),redirect:'error'});
 if(!r.ok)throw Object.assign(Error('Garmin lehnt den Schlüssel ab ('+r.status+').'),{status:r.status});const v=parseTokenResponse(await r.text());token=v.token;tokenKey=key;tokenUntil=Date.now()+v.expiresIn*1000-60000;return token;
}
async function garmin(p,binary=false,retry=true){if(!allowedPath(p))throw Object.assign(Error('Nicht erlaubter Garmin-Pfad.'),{status:400});const auth=await accessToken();const r=await fetch('https://personal.connectapi.garmin.com'+p,{headers:{Authorization:'Bearer '+auth,Accept:binary?'application/zip':'application/json'},signal:AbortSignal.timeout(60000),redirect:'error'});
 if(r.status===401&&retry){await accessToken(true);return garmin(p,binary,false)}if(!r.ok&&r.status!==204)throw Object.assign(Error('Garmin-Abruf fehlgeschlagen ('+r.status+').'),{status:r.status,retryAfter:r.headers.get('retry-after')});if(r.status===204)return null;return binary?Buffer.from(await r.arrayBuffer()):r.json();
}
const csrf=randomBytes(32).toString('hex');const cfg=await config();const port=Number(cfg.PORT)||4387;
function json(res,value,code=200){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value))}
async function body(req){let text='';for await(const c of req){text+=c;if(text.length>150*1024*1024)throw Error('Datei zu groß (max. 150 MB).')}return text?JSON.parse(text):{}}
function begin(){if(status.running)return;stop=false;status={running:true,label:'Verbindung wird hergestellt',done:0};synchronize({db,request:garmin,save,report:s=>status={...status,...s},cancel:()=>stop}).catch(e=>{status={...status,running:false,error:true,label:e.message}})}
const server=http.createServer(async(req,res)=>{try{
 const host=req.headers.host;if(host!==`127.0.0.1:${port}`&&host!==`localhost:${port}`){res.writeHead(403);return res.end('Nur lokaler Zugriff.')}const origin=req.headers.origin;if(origin&&origin!==`http://127.0.0.1:${port}`&&origin!==`http://localhost:${port}`){res.writeHead(403);return res.end('Fremde Herkunft abgelehnt.');}
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
 const u=new URL(req.url,'http://'+host),p=u.pathname;
 if(p==='/api/status'&&req.method==='GET')return json(res,{...status,configured:!!(await config()).GARMIN_API_KEY,native:false,csrf,lastSync:db.lastSync,storage:'Nur auf diesem PC'});
 if(p.startsWith('/api/')){
  if(req.method==='POST'){if(req.headers['content-type']?.split(';')[0]!=='application/json'||req.headers['x-stride-token']!==csrf)return json(res,{error:'Ungültige lokale Anfrage.'},403)}
  if(p==='/api/data'&&req.method==='GET')return json(res,db);
  if(p==='/api/sync'&&req.method==='POST'){await body(req);begin();return json(res,status)}
  if(p==='/api/stop'&&req.method==='POST'){stop=true;return json(res,{ok:true})}
  if(p==='/api/test'&&req.method==='POST'){await body(req);await accessToken(true);return json(res,{ok:true,message:'Garmin-Verbindung hergestellt.'})}
  if(p==='/api/settings'&&req.method==='POST'){const v=await body(req);if(status.running)throw Error('Bitte den Import zuerst pausieren.');const next={...db.settings};for(const k of ['startDate','detailed','cycle','goalHours','raceDate','raceName','autoSync','sleepTarget'])if(k in v)next[k]=v[k];db.settings=validateSettings(next);await save(db);return json(res,{ok:true})}
  if(p==='/api/notes'&&req.method==='POST'){const v=await body(req);db.notes??=[];if(v.remove)db.notes=db.notes.filter(n=>n.id!==v.remove);else {if(!validateDate(v.date))throw Error('Ungültiges Notizdatum.');db.notes.push({id:randomBytes(8).toString('hex'),date:v.date,text:String(v.text||'').slice(0,3000),feeling:v.feeling||'neutral'})}await save(db);return json(res,{ok:true})}
  if(p==='/api/import'&&req.method==='POST'){if(status.running)throw Error('Bitte Import erst pausieren.');const v=await body(req);db=validateArchive(v);delete db.demo;await save(db);return json(res,{ok:true})}
  if(p==='/api/export'&&req.method==='GET'){res.setHeader('Content-Disposition','attachment; filename="stride-archiv.json"');return json(res,db)}
  if(p==='/api/reset'&&req.method==='POST'){if(status.running)throw Error('Bitte Import erst pausieren.');await body(req);db=blank();await save(db);return json(res,{ok:true})}
  if(p==='/api/original'&&req.method==='GET'){const id=u.searchParams.get('id');if(!/^\d+$/.test(id))throw Error('Ungültige Aktivität.');const zip=await garmin('/download-service/files/activity/'+id,true);res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':`attachment; filename="garmin-${id}.zip"`});return res.end(zip)}
  return json(res,{error:'Unbekannte Aktion.'},404);
 }
 if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end()}
 const file=p==='/'?'index.html':decodeURIComponent(p).slice(1);if(!/^[a-zA-Z0-9_./-]+$/.test(file)||file.split('/').some(p=>p==='..'||p.startsWith('.'))) {res.writeHead(404);return res.end()}
 const full=path.resolve(root,'public',file);if(!full.startsWith(path.join(root,'public')+path.sep)){res.writeHead(404);return res.end()}
 const content=await fs.readFile(full).catch(()=>null);if(content===null){res.writeHead(404);return res.end()}
 const types={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.woff2':'font/woff2'};
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");res.writeHead(200,{'Content-Type':types[path.extname(full)]||'application/octet-stream','Cache-Control':file==='sw.js'?'no-cache':'no-cache'});res.end(req.method==='HEAD'?undefined:content);
 }catch(e){json(res,{error:e.status===401?e.message:e.message||'Die Aktion konnte nicht abgeschlossen werden.'},e.status&&e.status>=400&&e.status<=599?e.status:400)}});
server.listen(port,'127.0.0.1',()=>console.log(`STRIDE bereit: http://127.0.0.1:${port}`));
setInterval(()=>{if(db.settings.autoSync&&!status.running&&(!db.lastSync||Date.now()-Date.parse(db.lastSync)>6*3600000))begin()},60000).unref();
