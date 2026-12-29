export const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const shift = (date,n) => {const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
export const num = x => typeof x==='number' && Number.isFinite(x) && x>=0 ? x : null;
export const mean = a => {const v=a.filter(x=>num(x)!==null);return v.length?v.reduce((s,x)=>s+x,0)/v.length:null};
export const sum = a => a.reduce((s,x)=>s+(num(x)??0),0);
export const round = (x,n=0) => x==null?null:Math.round(x*10**n)/10**n;
export const blank = () => ({version:1,days:{},activities:{},raw:{},completed:{},errors:[],settings:{startDate:'2000-01-01',detailed:false,cycle:false,goalHours:10,raceDate:'',raceName:'Mein Triathlon',autoSync:false,sleepTarget:8},notes:[],lastSync:null});
export const sportOf = k => /swim/i.test(k)?'swim':/cycl|bik/i.test(k)?'bike':/run|trail|treadmill/i.test(k)?'run':/multi|triathlon/i.test(k)?'multi':'other';
export function normalizeActivity(a,detail){
 const s=detail?.summaryDTO||a;const key=detail?.activityTypeDTO?.typeKey||a.activityType?.typeKey||'other';
 return {id:String(a.activityId||detail?.activityId),name:detail?.activityName||a.activityName||key,date:(s.startTimeLocal||a.startTimeLocal||'').slice(0,10),start:s.startTimeLocal||a.startTimeLocal,sport:sportOf(key),type:key,parentId:a.parentId||detail?.parentId||null,isParent:!!(a.isParent||a.parent||detail?.isMultiSportParent),distance:num(s.distance),duration:num(s.duration),hr:num(s.averageHR),power:num(s.averagePower??s.avgPower),speed:num(s.averageSpeed),load:num(s.activityTrainingLoad),tss:num(s.trainingStressScore),aerobic:num(s.trainingEffect??s.aerobicTrainingEffect),anaerobic:num(s.anaerobicTrainingEffect),vo2:num(a.vO2MaxValue),elevation:num(s.elevationGain),calories:num(s.calories),swolf:num(s.averageSWOLF??s.averageSwolf),ftp:num(s.functionalThresholdPower??a.maxFtp),cadence:num(s.averageRunCadence??a.averageRunningCadenceInStepsPerMinute??s.averageBikeCadence??a.averageBikingCadenceInRevPerMinute),zones:[1,2,3,4,5].map(i=>num(a['hrTimeInZone_'+i])),detail:!!detail};
}
const arr = (v,keys=[]) => Array.isArray(v)?v:keys.reduce((a,k)=>a||(Array.isArray(v?.[k])?v[k]:null),null)||[];
export function ingest(db,kind,payload){
 const day=(date)=>date ? (db.days[date]??={date}) : null;
 if(kind==='summary')for(const x of arr(payload,['data'])){const d=day(x.calendarDate);if(!d)continue;Object.assign(d,{steps:num(x.movement?.steps?.value??x.totalSteps),rhr:num(x.heartRate?.restingValue??x.restingHeartRate),stress:num(x.stress?.avgLevel??x.averageStressLevel),battery:num(x.bodyBattery?.maxValue??x.bodyBatteryHighestValue),batteryLatest:num(x.bodyBattery?.latestValue??x.bodyBatteryMostRecentValue),batteryLow:num(x.bodyBattery?.minValue??x.bodyBatteryLowestValue),charged:num(x.bodyBattery?.chargedValue??x.bodyBatteryChargedValue),drained:num(x.bodyBattery?.drainedValue??x.bodyBatteryDrainedValue),calories:num(x.calories?.burnedTotal??x.totalKilocalories),activeCalories:num(x.calories?.burnedActive??x.activeKilocalories),spo2:num(x.pulseOx?.avgValue??x.averageSpo2),respiration:num(x.respiration?.avgValue??x.avgWakingRespirationValue),hydration:num(x.hydration?.consumedInFractionalMl??x.hydrationValueInML)})}
 if(kind==='sleep')for(const x of arr(payload,['dailySleepDTO','data'])){const d=day(x.calendarDate);if(!d)continue;Object.assign(d,{sleep:num(x.sleepTimeSeconds)==null?null:x.sleepTimeSeconds/3600,sleepScore:num(x.sleepScores?.overall?.value),deep:num(x.deepSleepSeconds),light:num(x.lightSleepSeconds),rem:num(x.remSleepSeconds),awake:num(x.awakeSleepSeconds),sleepNeed:num(x.sleepNeed?.actual),sleepStart:x.sleepStartTimestampLocal,sleepEnd:x.sleepEndTimestampLocal,sleepStress:num(x.avgSleepStress)})}
 if(kind==='hrv')for(const x of arr(payload,['hrvSummaries','data'])){const d=day(x.calendarDate);if(d)Object.assign(d,{hrv:num(x.lastNightAvg),hrvWeekly:num(x.weeklyAvg),hrvStatus:x.status,hrvBaseline:x.baseline})}
 if(kind==='weight')for(const x of arr(payload,['data'])){const d=day(x.calendarDate||x.date?.slice(0,10));if(d)Object.assign(d,{weight:num(x.weight),bodyFat:num(x.bodyFat)})}
 if(kind==='weightSummary')for(const x of arr(payload,['dailyWeightSummaries'])){const v=x.latestWeight||x.allWeightMetrics?.at(-1);if(!v)continue;const d=day(x.summaryDate||v.calendarDate||v.date?.slice(0,10));if(d)Object.assign(d,{weight:num(v.weight),bodyFat:num(v.bodyFat)})}
 if(kind==='hydration')for(const x of arr(payload)){const d=day(x.calendarDate);if(d)d.hydration=num(x.valueInML)}
 if(kind==='fitness') {const x=Array.isArray(payload)?payload[0]:payload;if(x)db.fitness=x}
 if(kind==='profile')db.profile=payload;
 if(kind==='zones')db.zones=payload;
}
export function aggregate(db,start,end){
 const days=Object.values(db.days).filter(d=>d.date>=start&&d.date<=end).sort((a,b)=>a.date.localeCompare(b.date));
 const all=Object.values(db.activities);const parentIds=new Set(all.filter(a=>a.parentId).map(a=>String(a.parentId)));
 const activities=all.filter(a=>a.date>=start&&a.date<=end&&!parentIds.has(a.id)).sort((a,b)=>(b.start||b.date).localeCompare(a.start||a.date));
 return {days,activities,hours:sum(activities.map(a=>a.duration))/3600,load:sum(activities.map(a=>a.load)),sleep:mean(days.map(d=>d.sleep)),hrv:mean(days.map(d=>d.hrv)),rhr:mean(days.map(d=>d.rhr)),stress:mean(days.map(d=>d.stress))};
}
export function correlation(pairs){
 const p=pairs.filter(([a,b])=>num(a)!==null&&num(b)!==null);if(p.length<14)return null;
 const mx=mean(p.map(v=>v[0])),my=mean(p.map(v=>v[1]));let top=0,x=0,y=0;
 for(const[a,b]of p){top+=(a-mx)*(b-my);x+=(a-mx)**2;y+=(b-my)**2}return x&&y?{r:top/Math.sqrt(x*y),n:p.length}:null;
}
export function readiness(db,date=today()){
 const d=db.days[date];if(!d)return {score:null,label:'Noch keine aktuellen Daten',signals:[],date};
 const baseline=aggregate(db,shift(date,-28),shift(date,-1));const signals=[];
 if(num(d.sleep)!==null)signals.push({name:'Schlaf',value:Math.max(0,Math.min(100,d.sleep/(db.settings.sleepTarget||8)*100)),detail:`${round(d.sleep,1)} h / ${db.settings.sleepTarget||8} h Ziel`});
 const hrvN=baseline.days.filter(d=>num(d.hrv)!==null).length;
 if(num(d.hrv)!==null&&baseline.hrv>0&&hrvN>=14)signals.push({name:'HRV',value:Math.max(0,Math.min(100,75+(d.hrv/baseline.hrv-1)*200)),detail:`${d.hrv} ms · Basis ${round(baseline.hrv)} ms (${hrvN} Nächte)`});
 const rhrN=baseline.days.filter(d=>num(d.rhr)!==null).length;
 if(num(d.rhr)!==null&&baseline.rhr>0&&rhrN>=14)signals.push({name:'Ruhepuls',value:Math.max(0,Math.min(100,85-(d.rhr-baseline.rhr)*5)),detail:`${d.rhr} bpm · Basis ${round(baseline.rhr)} bpm (${rhrN} Tage)`});
 const score=signals.length>=2?round(mean(signals.map(x=>x.value))):null;
 return {score,label:score==null?'Datenbasis aufbauen':score>=80?'Gut erholt':score>=60?'Bewusst dosieren':'Erholung priorisieren',signals,date};
}
export function insights(db,date=today()){
 const now=aggregate(db,shift(date,-6),date),prev=aggregate(db,shift(date,-13),shift(date,-7)),base=aggregate(db,shift(date,-34),shift(date,-7));const out=[];
 const add=(tone,title,text,evidence)=>out.push({tone,title,text,evidence});const r=readiness(db,date);
 if(r.score!=null)add(r.score>=80?'green':r.score>=60?'amber':'red',r.score>=80?'Eine gute Basis für heute.':r.score>=60?'Heute mit Gefühl trainieren.':'Erholung verdient heute Vorrang.',r.score>=80?'Deine aktuellen Signale wirken stabil. Berücksichtige dein Körpergefühl und den bestehenden Trainingsplan.':r.score>=60?'Prüfe vor einer intensiven Einheit, ob du dich auch subjektiv erholt fühlst. Eine lockere Alternative kann sinnvoll sein.':'Mehrere Signale sind gedämpft. Erwäge eine Pause oder eine lockere Einheit und beobachte die nächsten Tage.',r.signals.map(s=>s.name+': '+s.detail).join(' · '));
 if(now.days.filter(d=>d.sleep!=null).length>=4&&prev.days.filter(d=>d.sleep!=null).length>=4){const diff=(now.sleep-prev.sleep)*60;add(diff>=0?'green':'amber',diff>=0?'Dein Schlaf gewinnt an Zeit.':'Deine Nächte werden kürzer.',`Im Schnitt ${Math.abs(round(diff))} Minuten ${diff>=0?'mehr':'weniger'} Schlaf als in den sieben Tagen davor. Beobachte, ob sich Erholung und Trainingsgefühl mitverändern.`,`7 Tage: ${round(now.sleep,1)} h · davor: ${round(prev.sleep,1)} h; mindestens 4 Nächte je Zeitraum.`)}
 if(prev.hours>1&&now.activities.length>=3){const pct=(now.hours/prev.hours-1)*100;add(pct>20?'amber':'blue',pct>20?'Dein Umfang steigt deutlich.':'Dein Trainingsrhythmus im Blick.',`${round(now.hours,1)} Stunden gegenüber ${round(prev.hours,1)} Stunden in der Vorwoche (${pct>0?'+':''}${round(pct)} %). ${pct>20?'Ein großer Sprung ist ein Anlass, Erholung und Beschwerden genauer zu beobachten.':'Die reine Dauer sagt wenig über Intensität oder Trainingsqualität aus.'}`,'Vergleich zweier Kalenderfenster von je 7 Tagen. 20 % ist eine Orientierung dieser App, keine medizinische Risikogrenze.')}
 const pairs=base.days.concat(now.days).map(d=>[d.sleep,db.days[shift(d.date,1)]?.hrv]);const c=correlation(pairs);
 if(c)add('purple','Schlaf & HRV: dein persönliches Muster.',`In ${c.n} Nächtepaaren liegt der Zusammenhang zwischen Schlafdauer und HRV am Folgetag bei r = ${c.r.toFixed(2)}. ${Math.abs(c.r)<.3?'Das Muster ist in diesem Fenster schwach.':'Das ist ein beobachteter Zusammenhang, keine Ursache-Wirkung-Aussage.'}`,'Pearson-Korrelation. Es werden nur vollständige Paare verwendet. Belastung, Krankheit, Messbedingungen und andere Faktoren können mitwirken.');
 const tri=['swim','bike','run'].map(s=>({s,n:now.activities.filter(a=>a.sport===s).length}));if(now.activities.length>=4&&tri.some(x=>x.n===0))add('blue','Drei Disziplinen, ein Gesamtbild.',`In den letzten sieben Tagen fehlt ${tri.filter(x=>!x.n).map(x=>({swim:'Schwimmen',bike:'Radfahren',run:'Laufen'}[x.s])).join(' und ')} im Aktivitätsarchiv. Prüfe, ob das zu deiner aktuellen Trainingsphase passt.`,'Aus aufgezeichneten Aktivitäten. Fehlende Aufzeichnungen und geplante Entlastungswochen bleiben möglich.');
 if(!out.length)add('blue','Deine Muster brauchen Daten.','Verbinde Garmin und importiere deine Historie. Hinweise erscheinen erst, wenn genug passende Messungen vorliegen.','Erholung: mindestens 2 aktuelle Signale; HRV- und Pulsbasis: mindestens 14 Messungen; Korrelation: mindestens 14 vollständige Paare.');return out;
}
export const categories=[
 ['summary','Tagesübersichten','Bewegung, Kalorien, Puls, Stress, Body Battery, Atmung, SpO₂'],['sleep','Schlaf','Dauer, Phasen, Score, Schlafbedarf'],['hrv','HRV','Nachtwerte, persönliche Baseline, Status'],['hydration','Flüssigkeit','Protokollierte Aufnahme und Ziele'],['weight','Körperwerte','Gewicht und vorhandene Körperzusammensetzung'],['fitness','Fitnessalter','Garmin-Schätzung und Komponenten'],['zones','Herzfrequenzzonen','Deine konfigurierten Sportzonen'],['wellness','Health Snapshots','Aufgezeichnete Wellness-Aktivitäten'],['nutrition','Ernährung','Vorhandene Ernährungsprotokolle'],['battery','Body Battery im Tagesverlauf','Zeitreihe und aufgelistete Einflussfaktoren'],['heartrate','Puls im Tagesverlauf','Verfügbare Herzfrequenzmessungen'],['spo2','SpO₂ im Tagesverlauf','Verfügbare Messungen und Höhenanpassung'],['cycle','Zyklusdaten (optional)','Nur bei bewusster Aktivierung'],['workouts','Aktivitätsdetails','Messwerte, Splits, verknüpfte Workouts'],['original','Originaldateien','Garmin-Download als ZIP mit Originaldatei, bei Bedarf']
];
export function demo(){
 const db=blank();let seed=42;const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296};const end=today();
 for(let i=179;i>=0;i--){const date=shift(end,-i),growth=(179-i)/179;const dip=i>=10&&i<16;const sleep=6.9+growth*.8+(rand()-.5)*1.3-(dip?.7:0);db.days[date]={date,sleep,hrv:round(49+growth*14+(rand()-.5)*15-(dip?13:0)),rhr:round(53-growth*7+(rand()-.5)*5+(dip?5:0)),sleepScore:round(72+growth*16+(rand()-.5)*15),stress:round(25+rand()*16),battery:round(70+rand()*25),batteryLatest:round(30+rand()*35),steps:round(6500+rand()*6500),deep:round(sleep*3600*.2),rem:round(sleep*3600*.24),light:round(sleep*3600*.56),awake:round(rand()*1800),spo2:round(96+rand()*3),respiration:round(13+rand()*3,1),hydration:round(1900+rand()*1300),weight:round(76-growth*2+(rand()-.5),1),calories:round(2300+rand()*800)};
 if(i%7!==3&&i%7!==6){const sport=['run','bike','swim','run','bike','swim','run'][i%7];const duration=round((sport==='bike'?6500:sport==='swim'?2700:3700)*(0.7+rand()*.6));const distance=round(duration*(sport==='bike'?8.2:sport==='swim'?.82:3.0+growth*.35));const id='demo-'+i;db.activities[id]={id,date,start:date+'T07:30:00',name:sport==='bike'?'Grundlage · Ausfahrt':sport==='swim'?'Technik & ruhige Bahnen':i%3===0?'Locker durch den Morgen':'Ausdauerlauf',sport,type:sport==='bike'?'cycling':sport==='swim'?'lap_swimming':'running',duration,distance,hr:round(128+rand()*24),power:sport==='bike'?round(165+growth*30+rand()*35):null,load:round(50+duration/65),aerobic:round(2+rand()*1.6,1),vo2:sport==='run'?round(49+growth*5,1):null,elevation:sport==='bike'?round(200+rand()*500):round(rand()*120),zones:[round(duration*.2),round(duration*.55),round(duration*.18),round(duration*.06),round(duration*.01)]};}}
 db.settings.goalHours=10;db.demo=true;return db;
}
