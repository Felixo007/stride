import {blank,today,shift,normalizeActivity,ingest} from './core.mjs';
export const delay=ms=>new Promise(r=>setTimeout(r,ms));
export function validateDate(d){return /^\d{4}-\d{2}-\d{2}$/.test(d)&&!Number.isNaN(Date.parse(d))&&new Date(d+'T12:00:00Z').toISOString().slice(0,10)===d}
export function validateSettings(s){
 if(!s||typeof s!=='object'||!validateDate(s.startDate)||s.startDate<'1980-01-01'||s.startDate>today())throw Error('Ungültiges Startdatum.');
 for(const[k,min,max]of [['goalHours',1,60],['sleepTarget',5,12]])if(typeof s[k]!=='number'||!Number.isFinite(s[k])||s[k]<min||s[k]>max)throw Error('Ungültiges Ziel: '+k);
 if(typeof s.raceName!=='string'||s.raceName.length>100||typeof s.raceDate!=='string'||s.raceDate&&!validateDate(s.raceDate))throw Error('Ungültige Wettkampfangaben.');
 for(const k of ['detailed','cycle','autoSync'])if(k in s&&typeof s[k]!=='boolean')throw Error('Ungültige Importoption.');return s;
}
export function validateArchive(v){
 if(!v||v.version!==1||!v.days||typeof v.days!=='object'||Array.isArray(v.days)||!v.activities||Array.isArray(v.activities)||typeof v.activities!=='object'||!v.raw||typeof v.raw!=='object'||Array.isArray(v.raw)||!v.completed||typeof v.completed!=='object'||Array.isArray(v.completed))throw Error('Ungültiges STRIDE-Archiv.');
 validateSettings(v.settings);
 for(const[date,d]of Object.entries(v.days))if(!validateDate(date)||!d||d.date!==date)throw Error('Ungültiger Messtag im Archiv.');
 for(const[id,a]of Object.entries(v.activities))if(!a||a.id!==id||!validateDate(a.date)||!['run','bike','swim','multi','other'].includes(a.sport))throw Error('Ungültige Aktivität im Archiv.');
 if(v.notes&&!Array.isArray(v.notes))throw Error('Ungültige Notizen.');return v;
}
export function allowedPath(path){return /^\/(?:activity-service\/activity\/\d+(?:\/workouts)?|activitylist-service\/activities\/search\/activities|biometric-service\/heartRateZones\/v2|download-service\/files\/activity\/\d+|fitnessage-service\/fitnessage\/v2\/\d{4}-\d{2}-\d{2}|goal-service\/goal\/user\/effective\/weightgoal\/\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2}|hrv-service\/hrv\/(?:daily\/\d{4}-\d{2}-\d{2}\/)?\d{4}-\d{2}-\d{2}|nutrition-service\/food\/logs\/\d{4}-\d{2}-\d{2}|periodichealth-service\/menstrualcycle\/(?:summary|dayview)\/\d{4}-\d{2}-\d{2}|sleep-service\/sleep\/(?:dailySleep|dailySleepSummariesByDate)|userprofile-service\/userprofile\/settings|usersummary-service\/(?:stats\/(?:hydration|steps|stress)\/daily\/\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2}|usersummary\/daily|v2\/dailysummaries)|weight-service\/weight\/(?:all|range)\/\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2}|wellness-service\/wellness\/(?:bodyBattery\/reports\/daily|daily\/spo2acclimation\/\d{4}-\d{2}-\d{2}|dailyHeartRate)|wellnessactivity-service\/activity\/summary\/range\/\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2})(?:\?[^#]*)?$/.test(path)&&!path.includes('..')&&!path.includes('://')&&!path.includes('\\')}
export async function synchronize({db=blank(),request:upstream,save,report=()=>{},cancel=()=>false,pause=delay}){
 const end=today(),start=db.settings.startDate||'2000-01-01';if(!validateDate(start)||start>end||start<'1980-01-01')throw Error('Bitte ein gültiges Startdatum ab 1980 bis heute wählen.');
 db.errors=[];let done=0,skipped=0;const fresh=shift(end,-3);const blocked=new Set(),changed=new Set();
 let requestTail=Promise.resolve(),lastStarted=0,pausedUntil=0,requestGap=350;
 const request=async path=>{const slot=requestTail.then(async()=>{const wait=Math.max(0,lastStarted+requestGap-Date.now(),pausedUntil-Date.now());if(wait)await pause(wait);if(cancel())throw Error('Import pausiert.');lastStarted=Date.now()});requestTail=slot.catch(()=>{});await slot;return upstream(path)};
 const parallel=async(items,task)=>{let cursor=0,failure;await Promise.all(Array.from({length:Math.min(3,items.length)},async()=>{while(!failure){const i=cursor++;if(i>=items.length)return;try{await task(items[i])}catch(e){failure??=e}}}));if(failure)throw failure};
 const call=async(kind,path,{key=path,refresh=false,optional=true}={})=>{
  if(cancel())throw Error('Import pausiert. Der gespeicherte Fortschritt bleibt erhalten.');
  if(!refresh&&db.completed[key]){skipped++;return null}if(blocked.has(kind))return null;
  report({running:true,done,skipped,label:kind,path});
  let value;
  for(let n=0;n<5;n++)try{value=await request(path);break}catch(e){
   if(cancel())throw Error('Import pausiert. Der gespeicherte Fortschritt bleibt erhalten.');
   if(e.status===429){const wait=Math.min(60000,Math.max(1000,Number(e.retryAfter||0)*1000,2000*2**n));requestGap=Math.max(requestGap,650);pausedUntil=Math.max(pausedUntil,Date.now()+wait);report({running:true,done,skipped,label:'Garmin-Limit · warte '+wait/1000+' s'});if(n===4)throw Error('Garmin-Anfragelimit erreicht. Bitte später fortsetzen.');await pause(wait);continue}
   if(e.status===401||e.status===403){if(e.status===401||!optional)throw Error('Garmin-Zugang abgelehnt. Bitte Schlüssel und Berechtigungen prüfen.');blocked.add(kind)}
   if(e.status===404||e.status===204){value=null;break}
   if(kind==='weight'&&e.status===400)blocked.add(kind);
   const message=kind==='weight'&&e.status===400?'Gewicht: Garmin-Antwort 400 beim Einzelabruf; der alternative Bereichsabruf mit allen Messungen wird verwendet.':`${kind}: ${e.status||'Netzwerkfehler'} · ${path}`;db.errors.push({at:new Date().toISOString(),kind,path,status:e.status||0,message});db.errors=db.errors.slice(-500);
   await save(db);if(!optional||!e.status||e.status>=500)throw Error('Import unterbrochen: '+message);return null;
  }
  if(value!==undefined){db.raw[key]={kind,path,at:new Date().toISOString(),data:value};db.completed[key]=new Date().toISOString();ingest(db,kind,value);done++;if(done%20===0)await save(db)}await pause(300);return value;
 };
 try{
 await call('profile','/userprofile-service/userprofile/settings',{refresh:true,optional:false});
 await call('zones','/biometric-service/heartRateZones/v2');
 // Paginate until Garmin returns an empty page. Parent + child records are retained.
 for(let offset=0;;offset+=99){if(cancel())throw Error('Import pausiert.');const path=`/activitylist-service/activities/search/activities?start=${offset}&limit=99&excludeChildren=false&sortOrder=desc`;let list;
  for(let n=0;n<5;n++)try{list=await request(path);break}catch(e){if(e.status!==429||n===4)throw e;report({running:true,done,skipped,label:'Aktivitätslimit · kurze Pause'});await pause(Math.min(60000,Math.max(Number(e.retryAfter||0)*1000,2000*2**n)))}
  if(!Array.isArray(list))throw Error('Unerwartete Garmin-Aktivitätsantwort.');for(const a of list)if(a.activityId){if(JSON.stringify(db.raw['list-'+a.activityId]?.data)!==JSON.stringify(a))changed.add(String(a.activityId));db.raw['list-'+a.activityId]={kind:'activityList',data:a};db.activities[String(a.activityId)]=normalizeActivity(a,db.raw['/activity-service/activity/'+a.activityId]?.data)}done++;report({running:true,done,skipped,label:'Aktivitätsarchiv · '+Object.keys(db.activities).length+' Aktivitäten'});await save(db);if(!list.length)break;await pause(300);
 }
 await call('fitness',`/fitnessage-service/fitnessage/v2/${end}?fullHistoryScan=true`,{refresh:true});
 // Activity summaries, splits and linked workouts are imported independently of daily details.
 for(const a of Object.values(db.activities))if(/^\d+$/.test(a.id)){
  const p='/activity-service/activity/'+a.id,refresh=a.date>=fresh||changed.has(a.id),detail=await call('activity',p,{refresh});if(detail)db.activities[a.id]=normalizeActivity({activityId:a.id,startTimeLocal:a.start,activityType:{typeKey:a.type},...db.raw['list-'+a.id]?.data},detail);
  await call('workouts',p+'/workouts',{refresh});
 }
 // 28-day windows respect the shortest documented range limit; empty windows are checkpointed.
 for(let to=end;to>=start;){const block=Math.floor((Date.parse(to)-Date.parse(start))/86400000/28),from=shift(start,block*28),q=`startDate=${from}&endDate=${to}`,refresh=to>=fresh;
  await parallel([['summary',`/usersummary-service/v2/dailysummaries?${q}`],['sleep',`/sleep-service/sleep/dailySleepSummariesByDate?${q}`],['hrv',`/hrv-service/hrv/daily/${from}/${to}`],['hydration',`/usersummary-service/stats/hydration/daily/${from}/${to}`],['weight',`/weight-service/weight/all/${from}/${to}`],['wellness',`/wellnessactivity-service/activity/summary/range/${from}/${to}`],['battery',`/wellness-service/wellness/bodyBattery/reports/daily?${q}`],['steps',`/usersummary-service/stats/steps/daily/${from}/${to}`],['stress',`/usersummary-service/stats/stress/daily/${from}/${to}`],['weightSummary',`/weight-service/weight/range/${from}/${to}?includeAll=true`],['goals',`/goal-service/goal/user/effective/weightgoal/${from}/${to}`]],async([k,p])=>call(k,p,{refresh}));
  await save(db);to=shift(from,-1);
 }
 if(db.settings.detailed)for(let d=end;d>=start;d=shift(d,-1))for(const[k,p]of [['heartrate',`/wellness-service/wellness/dailyHeartRate?date=${d}`],['spo2',`/wellness-service/wellness/daily/spo2acclimation/${d}`],['hrvDetail',`/hrv-service/hrv/${d}`],['nutrition',`/nutrition-service/food/logs/${d}`],['fitnessHistory',`/fitnessage-service/fitnessage/v2/${d}?fullHistoryScan=false`],['dailyLegacy',`/usersummary-service/usersummary/daily?calendarDate=${d}`],['sleepDetail',`/sleep-service/sleep/dailySleep?date=${d}`]])await call(k,p,{refresh:d>=fresh});
 if(db.settings.cycle)for(let d=end;d>=start;d=shift(d,-1))for(const type of ['summary','dayview'])await call('cycle',`/periodichealth-service/menstrualcycle/${type}/${d}`,{refresh:d>=fresh});
 db.lastSync=new Date().toISOString();await save(db);report({running:false,done,skipped,label:db.errors.length?'Import mit Hinweisen abgeschlossen':'Import abgeschlossen',errors:db.errors.length});return db;
 }catch(e){await save(db);report({running:false,done,skipped,label:e.message,error:true});throw e}
}
