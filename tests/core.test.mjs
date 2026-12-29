import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,ingest,normalizeActivity,aggregate,readiness,correlation,shift,today,demo} from '../public/core.mjs';
import {allowedPath,synchronize,validateDate} from '../public/sync.mjs';

test('Garmin V2 metrics and absent sentinel values are normalized without zero-filling',()=>{
 const db=blank();ingest(db,'summary',{data:[{calendarDate:'2026-10-20',heartRate:{restingValue:48},stress:{avgLevel:-1},bodyBattery:{maxValue:89,latestValue:34},movement:{steps:{value:7000}},calories:{burnedTotal:2800},pulseOx:{avgValue:98}}]});
 ingest(db,'sleep',[{calendarDate:'2026-10-20',sleepTimeSeconds:27000,sleepScores:{overall:{value:88}},deepSleepSeconds:5400}]);ingest(db,'hrv',{hrvSummaries:[{calendarDate:'2026-10-20',lastNightAvg:62}]});
 assert.equal(db.days['2026-10-20'].sleep,7.5);assert.equal(db.days['2026-10-20'].stress,null);assert.equal(db.days['2026-10-20'].rhr,48);assert.equal(db.days['2026-10-20'].hrv,62);
 assert.equal(db.days['2026-10-20'].sleepScore,88);assert.equal(db.days['2026-10-20'].spo2,98);
});
test('activity conversion uses meters and seconds, keeping sport-specific metrics',()=>{
 const a=normalizeActivity({activityId:42,activityName:'Ausfahrt',activityType:{typeKey:'cycling'},startTimeLocal:'2026-10-20T10:00:00',duration:3600,distance:30000,vO2MaxValue:55,hrTimeInZone_2:2000},{summaryDTO:{duration:3600,distance:30000,averagePower:210,averageHR:140,startTimeLocal:'2026-10-20T10:00:00'},activityTypeDTO:{typeKey:'cycling'}});
 assert.equal(a.sport,'bike');assert.equal(a.distance,30000);assert.equal(a.power,210);assert.equal(a.vo2,55);assert.equal(a.zones[1],2000);
});
test('multisport parents are retained but are not double-counted',()=>{
 const db=blank();db.activities={a:{id:'a',date:'2026-10-20',duration:5000},b:{id:'b',date:'2026-10-20',duration:2000,parentId:'a'},c:{id:'c',date:'2026-10-20',duration:3000,parentId:'a'}};assert.equal(aggregate(db,'2026-10-20','2026-10-20').hours,5000/3600);
});
test('readiness needs current signals and at least 14 prior HRV/pulse observations',()=>{
 const db=blank(),date=today();db.days[date]={date,sleep:8,hrv:60,rhr:48};assert.equal(readiness(db,date).score,null);
 for(let i=1;i<=14;i++){const d=shift(date,-i);db.days[d]={date:d,hrv:60,rhr:48}}assert.equal(readiness(db,date).score,87);assert.equal(readiness(db,shift(date,1)).score,null);
});
test('correlation declines insufficient or constant data',()=>{
 assert.equal(correlation([[1,2],[2,3]]),null);assert.equal(correlation(Array.from({length:20},()=>[7,60])),null);assert.equal(correlation(Array.from({length:20},(_,i)=>[i,i*2])).r,1);
});
test('date and upstream destination validation rejects invalid inputs',()=>{
 assert.equal(validateDate('2026-02-30'),false);assert.equal(validateDate('2024-02-29'),true);
 for(const p of ['https://evil.example/a','//evil.example/a','/../.env','/userprofile-service/userprofile/settings/../secret','/x','/activity-service/activity/not-an-id'])assert.equal(allowedPath(p),false,p);
 assert.equal(allowedPath('/usersummary-service/v2/dailysummaries?startDate=2026-10-01&endDate=2026-10-22'),true);
});
test('full history does not stop on empty windows, pages until empty, and resumes detail checkpoints',async()=>{
 const db=blank(),end=today();db.settings.startDate=shift(end,-60);const calls=[];let saves=0;
 const request=async p=>{assert.equal(allowedPath(p),true,p);calls.push(p);if(p.includes('search/activities'))return p.includes('start=0&')?[{activityId:42,activityType:{typeKey:'cycling'},startTimeLocal:shift(end,-40)+'T10:00:00',duration:3600,distance:30000,vO2MaxValue:55}]:[];if(p==='/activity-service/activity/42')return {summaryDTO:{startTimeLocal:shift(end,-40)+'T10:00:00',duration:3600,distance:30000,averagePower:210},activityTypeDTO:{typeKey:'cycling'}};if(p.startsWith('/userprofile'))return {};return []};
 await synchronize({db,request,save:async()=>saves++,pause:async()=>{}});
 assert.equal(calls.filter(p=>p.startsWith('/usersummary-service/v2')).length,3);assert.ok(calls.some(p=>p.includes('start=99&')));assert.ok(db.lastSync);assert.ok(saves>0);assert.equal(db.activities['42'].power,210);
 const requestsBefore=calls.length;await synchronize({db,request,save:async()=>{},pause:async()=>{}});const resumed=calls.slice(requestsBefore);assert.equal(resumed.includes('/activity-service/activity/42'),false);assert.equal(db.activities['42'].power,210);assert.equal(db.activities['42'].vo2,55);assert.equal(resumed.filter(p=>p.startsWith('/usersummary-service/v2')).length,1);
});
test('rate limits are retried, permission failures are recorded, authentication errors stop',async()=>{
 const db=blank();db.settings.startDate=today();let tries=0;let delays=[];
 await synchronize({db,request:async p=>{if(p.startsWith('/userprofile')&&tries++===0)throw Object.assign(Error('limit'),{status:429,retryAfter:2});if(p.startsWith('/activitylist'))return [];if(p.startsWith('/biometric'))throw Object.assign(Error('no access'),{status:403});return []},save:async()=>{},pause:async ms=>delays.push(ms)});assert.ok(delays.includes(2000));assert.ok(db.errors.some(e=>e.status===403));
 const db2=blank();db2.settings.startDate=today();await assert.rejects(synchronize({db:db2,request:async()=>{throw Object.assign(Error('auth'),{status:401})},save:async()=>{},pause:async()=>{}}),/Zugang abgelehnt/);assert.equal(db2.lastSync,null);
});
test('demo contains all triathlon disciplines and never produces personal raw responses',()=>{
 const db=demo();assert.deepEqual([...new Set(Object.values(db.activities).map(a=>a.sport))].sort(),['bike','run','swim']);assert.equal(Object.keys(db.raw).length,0);assert.equal(db.demo,true);
});
test('weight range fallback retains measurements when the alternate endpoint returns 400',async()=>{
 const db=blank(),end=today();db.settings.startDate=shift(end,-60);let attempts=0;
 await synchronize({db,request:async p=>{if(p.startsWith('/activitylist'))return [];if(p.startsWith('/weight-service/weight/all')){attempts++;throw Object.assign(Error('bad request'),{status:400})}if(p.startsWith('/weight-service/weight/range'))return {dailyWeightSummaries:[{summaryDate:end,latestWeight:{calendarDate:end,weight:75.5,bodyFat:17}}]};return []},save:async()=>{},pause:async()=>{}});
 assert.equal(attempts,1);assert.equal(db.days[end].weight,75.5);assert.equal(db.days[end].bodyFat,17);assert.equal(db.errors.length,1);
});
test('parallel historical requests settle and save before reporting an interruption',async()=>{
 const db=blank();db.settings.startDate=today();let active=0,maxActive=0;
 const request=async p=>{if(p.startsWith('/activitylist'))return [];if(p.startsWith('/userprofile')||p.startsWith('/biometric'))return {};active++;maxActive=Math.max(maxActive,active);await new Promise(r=>setTimeout(r,p.startsWith('/usersummary-service/v2')?5:20));active--;if(p.startsWith('/usersummary-service/v2'))throw Object.assign(Error('temporary'),{status:503});return []};
 let lastSaved;await assert.rejects(synchronize({db,request,save:async v=>lastSaved=structuredClone(v),pause:async()=>{}}),/Import unterbrochen/);
 assert.ok(maxActive<=3);assert.equal(active,0);assert.ok(Object.keys(lastSaved.completed).some(p=>p.startsWith('/sleep-service')));assert.equal(lastSaved.lastSync,null);
});
