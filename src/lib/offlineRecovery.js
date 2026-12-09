// Minimal offline cashier view. Never caches tokens, passwords, customer details or full owner snapshots.
import {saveSnapshot,readJournal} from './offlineJournal.js';
import {fechaVenezuela} from './corteDelivery.js';
const POINTER='keiko-offline-cashier-v512';
const maxAge=12*60*60*1000;
export function buildCashierCache({db,user,jornada,revision,now=Date.now()}){
 if(!user?.active||user.role!=='cashier'||!user.permissions?.includes('ventas')||jornada?.userId!==user.id||!jornada.branchId||jornada.mode!=='worker'||jornada.day!==fechaVenezuela(new Date(now)))return null;
 const branchId=jornada.branchId;
 if(!db.branches?.some(b=>b.id===branchId&&b.active))return null;
 const sessions=(db.sessions||[]).filter(s=>s.branchId===branchId&&s.openedBy===user.id&&!s.closedAt).map(s=>({id:s.id,branchId:s.branchId,openedBy:s.openedBy,openedAt:s.openedAt,openingBs:s.openingBs,openingUsd:s.openingUsd,movements:[]}));
 if(sessions.length!==1)return null;
 const products=(db.products||[]).filter(p=>p.available===true).map(p=>({id:p.id,name:p.name,price:p.price,category:p.category,available:true,description:p.description||''}));
 const safeUser={id:user.id,name:user.name,role:'cashier',active:true,permissions:['ventas']};
 const settings={businessName:db.settings?.businessName||'Sushi Keiko',activeBranchId:branchId,bsPerUsd:db.settings?.bsPerUsd,bcvRateMeta:db.settings?.bcvRateMeta?{moneda:db.settings.bcvRateMeta.moneda,consultadoEn:db.settings.bcvRateMeta.consultadoEn,fuente:db.settings.bcvRateMeta.fuente}:null};
 const safeDb={settings,users:[safeUser],branches:db.branches.filter(b=>b.id===branchId).map(b=>({id:b.id,name:b.name,active:true})),products,sessions,orders:[],tables:(db.tables||[]).filter(t=>t.active&&(t.branchId||'central')===branchId).map(t=>({id:t.id,name:t.name,branchId,active:true})),ingredients:[],trips:[],extraTrips:[],stockMovements:[],branchStocks:{},authorizations:[],employees:[],employeePurchases:[],attendance:[],payroll:[],inventoryClosings:[],fxTrades:[],suppliers:[],expenses:[],employeeAdvances:[],workSession:jornada};
 return {version:1,savedAt:now,revision,jornada,userId:user.id,db:safeDb};
}
export function canRestoreCashier(cache,session,now=Date.now()){
 return !!(cache?.version===1&&session?.user?.id===cache.userId&&Number(session.expires_at)*1000>now&&cache.savedAt<=now&&now-cache.savedAt<=maxAge&&cache.jornada?.day===fechaVenezuela(new Date(now))&&cache.jornada.userId===cache.userId&&cache.db?.users?.[0]?.role==='cashier'&&cache.db.users[0].id===cache.userId);
}
export async function rememberCashier(input,storage=globalThis.localStorage){
 const cache=buildCashierCache(input);
 if(!cache){storage.removeItem(POINTER);return false;}
 const scope={userId:cache.userId,branchId:cache.jornada.branchId};
 await saveSnapshot(scope,cache);
 storage.setItem(POINTER,JSON.stringify(scope));return true;
}
export async function restoreCashier(session,storage=globalThis.localStorage,now=Date.now()){
 let scope;try{scope=JSON.parse(storage.getItem(POINTER));}catch{return null;}
 if(!scope||scope.userId!==session?.user?.id)return null;
 const cache=(await readJournal(scope)).snapshot;
 return canRestoreCashier(cache,session,now)?cache:null;
}
export function forgetCashier(storage=globalThis.localStorage){storage.removeItem(POINTER);}
