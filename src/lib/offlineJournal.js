/**
 * Durable command journal. Never stores passwords, Auth tokens or bank credentials.
 * All writes complete before the server call is made. IDs are never regenerated
 * on retry. A rejected operation blocks later operations instead of being deleted.
 */
const DB='keiko-offline-v512', STORE='journals';
export const QUEUEABLE=new Set(['offline_cash_sale','offline_action','create_order','edit_order','cancel_order','pay_order','order_status','open_shift','cash_move','close_shift','stock_move','stock_close','delivery_quote_v5','delivery_assign_v5','delivery_reassign_v5','delivery_status_v5','delivery_receive_v5','delivery_settle_v5','delivery_settle_batch_v5','assign_trip','trip_delivered','extra_trip','attendance_mark','employee_register','employee_set_active','employee_link_driver','payroll_run','payroll_run_v5']);
export const scopeKey=({userId,branchId})=>JSON.stringify([userId,branchId]);
export function failureKind(error){
 const status=error?.status==null?NaN:Number(error.status),code=String(error?.code||''),message=String(error?.message||error||'');
 if(status===401||code==='PGRST301'||/jwt expired/i.test(message))return 'auth';
 if(code==='42501'||status===403)return 'conflict';
 if(error?.name==='AbortError'||status===0||[408,429,500,502,503,504].includes(status)||/Failed to fetch|fetch failed|network|load failed|connection|timeout|timed out|bad gateway|service unavailable/i.test(message))return 'transport';
 return 'conflict';
}
export function newEntry({scope,action,data,id,now=new Date().toISOString(),projection=null}){
 if(!scope?.userId||!scope?.branchId||!QUEUEABLE.has(action)||!id)throw Error('Operación fuera del registro transaccional');
 if(data?.branchId!==scope.branchId)throw Error('Sucursal no coincide con la jornada');
 const sensitive=/^(password|passwd|access_token|refresh_token|authorization|service_role|secret|api_key|token)$/i;
 const inspect=value=>{if(value&&typeof value==='object')for(const [key,item] of Object.entries(value)){if(sensitive.test(key))throw Error('No se permiten credenciales en el diario');inspect(item);}};
 inspect(data);inspect(projection);
 return {id,scope:{...scope},action,data:structuredClone(data),createdAt:now,state:'pending',projection:projection&&structuredClone(projection),attempts:0,error:null};
}
export function appendEntry(journal,entry){
 if(journal.scope!==scopeKey(entry.scope))throw Error('Cuenta o sucursal distinta');
 if(journal.entries.some(x=>x.id===entry.id))throw Error('Identificador repetido');
 return {...journal,entries:[...journal.entries,entry]};
}
export const emptyJournal=scope=>({scope:scopeKey(scope),entries:[],snapshot:null,lastSync:null});
export function replaceEntry(journal,id,update){
 return {...journal,entries:journal.entries.map(x=>x.id===id?{...x,...update}:x)};
}
export const isPending=x=>!['synced','manual_resolved'].includes(x.state);
export function pendingCount(journal){return journal.entries.filter(isPending).length;}
export function firstPending(journal){return journal.entries.find(isPending)||null;}
export function compactJournal(journal){return {...journal,entries:journal.entries.filter(isPending)};}
export function exportPending(journal){return JSON.stringify({format:'keiko-offline-v512',scope:journal.scope,entries:journal.entries.filter(isPending)},null,2);}
function openDb(indexedDBImpl=globalThis.indexedDB){
 if(!indexedDBImpl)return Promise.reject(Error('Este dispositivo no admite almacenamiento persistente'));
 return new Promise((resolve,reject)=>{
  const req=indexedDBImpl.open(DB,1);
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE,{keyPath:'scope'});};
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Cierra otras pestañas para actualizar el almacenamiento'));
 });
}
/** Atomic read-modify-write, serialized by IndexedDB even across tabs. */
export async function mutateJournal(scope,mutate,indexedDBImpl){
 const db=await openDb(indexedDBImpl);
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite');const store=tx.objectStore(STORE);let next;
  const read=store.get(scopeKey(scope));
  read.onsuccess=()=>{try{next=mutate(read.result||emptyJournal(scope));store.put(next);}catch(e){reject(e);tx.abort();}};
  tx.oncomplete=()=>resolve(next);tx.onerror=()=>reject(tx.error||Error('No se pudo guardar'));tx.onabort=()=>reject(tx.error||Error('No se pudo guardar'));
 });}finally{db.close();}
}
export const readJournal=(scope,indexedDBImpl)=>mutateJournal(scope,j=>j,indexedDBImpl);
export const addToJournal=(entry,indexedDBImpl)=>mutateJournal(entry.scope,j=>appendEntry(j,entry),indexedDBImpl);
export const setJournalEntry=(scope,id,patch,indexedDBImpl)=>mutateJournal(scope,j=>replaceEntry(j,id,patch),indexedDBImpl);
export async function saveSnapshot(scope,snapshot,indexedDBImpl){
 return mutateJournal(scope,j=>({...j,snapshot:structuredClone(snapshot),lastSync:new Date().toISOString()}),indexedDBImpl);
}
/** Only one replay per account/branch on this device. Never replays as a different user. */
export async function replayJournal({scope,send,confirmed,read=readJournal,patch=setJournalEntry,locks=globalThis.navigator?.locks}){
 if(!locks?.request)throw Error('Sincronización segura no disponible en este navegador');
 return locks.request('keiko-sync:'+scopeKey(scope),async()=>{
  let count=0;
  for(;;){
   const row=firstPending(await read(scope));
   if(!row)return {state:'connected',count};
   if(row.state==='conflict')return {state:'conflict',count,id:row.id,error:row.error};
   if(scopeKey(row.scope)!==scopeKey(scope))throw Error('Cuenta distinta');
   await patch(scope,row.id,{attempts:row.attempts+1,state:'sending',error:null});
   let result;
   try{result=await send(row.action,row.data,row.id);}
   catch(error){
    const kind=failureKind(error),state=kind==='conflict'?'conflict':'pending';
    await patch(scope,row.id,{state,error:String(error?.message||error)});
    return {state:kind,count,id:row.id,error:String(error?.message||error)};
   }
   // Refresh the server snapshot before deleting. If the refresh fails, retry
   // using the same request ID (server returns the original receipt).
   try{await confirmed(result,row);}catch(error){
    await patch(scope,row.id,{state:'pending',error:String(error?.message||error)});
    return {state:'transport',count,id:row.id,error:String(error?.message||error)};
   }
   await patch(scope,row.id,{state:'synced',error:null});
   count++;
  }
 });
}

/** Recheck the original immutable operation; never invent a second receipt or discard a sale. */
export async function retryConflict(scope,id,{locks=globalThis.navigator?.locks,mutate=mutateJournal}={}){
 if(!locks?.request)throw Error('Bloqueo seguro no disponible');
 return locks.request('keiko-sync:'+scopeKey(scope),()=>mutate(scope,j=>{
  const first=firstPending(j);
  if(first?.id!==id||first.state!=='conflict')throw Error('Solo se puede revisar el primer conflicto de la cola');
  return replaceEntry(j,id,{state:'pending',error:null});
 }));
}
export async function listUserJournals(userId,indexedDBImpl){
 if(!userId)throw Error('Identidad requerida');
 const db=await openDb(indexedDBImpl);
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readonly'),r=tx.objectStore(STORE).getAll();
  r.onsuccess=()=>resolve(r.result.filter(j=>{try{return JSON.parse(j.scope)[0]===userId;}catch{return false;}}));
  r.onerror=()=>reject(r.error);
 });}finally{db.close();}
}
/** Password is used only in memory for the encrypted backup; not stored in the journal. */
export async function encryptPending(journals,passphrase,crypt=globalThis.crypto){
 if(typeof passphrase!=='string'||passphrase.length<12)throw Error('Usa una clave de respaldo de al menos 12 caracteres');
 const encoder=new TextEncoder(),salt=crypt.getRandomValues(new Uint8Array(16)),iv=crypt.getRandomValues(new Uint8Array(12));
 const base=await crypt.subtle.importKey('raw',encoder.encode(passphrase),'PBKDF2',false,['deriveKey']);
 const key=await crypt.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt']);
 const raw=encoder.encode(JSON.stringify({format:'keiko-offline-v512',journals:journals.map(j=>({scope:j.scope,entries:j.entries.filter(isPending)}))}));
 const encrypted=await crypt.subtle.encrypt({name:'AES-GCM',iv},key,raw);
 return JSON.stringify({format:'keiko-encrypted-v1',kdf:'PBKDF2-SHA256',iterations:600000,cipher:'AES-256-GCM',salt:Array.from(salt),iv:Array.from(iv),data:Array.from(new Uint8Array(encrypted))});
}

/** Import only a backup from the current account and branch; never replace a local journal. */
export async function decryptPending(serialized,passphrase,crypt=globalThis.crypto){
 if(typeof serialized!=='string'||serialized.length>20000000||typeof passphrase!=='string'||passphrase.length<12)throw Error('Respaldo o clave inválidos');
 const b=JSON.parse(serialized);
 const bytes=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(x=>Number.isInteger(x)&&x>=0&&x<=255);
 if(b.format!=='keiko-encrypted-v1'||b.kdf!=='PBKDF2-SHA256'||b.iterations!==600000||b.cipher!=='AES-256-GCM'||!bytes(b.salt,16)||!bytes(b.iv,12)||!Array.isArray(b.data)||b.data.length<16||!bytes(b.data,b.data.length))throw Error('Formato de respaldo inválido');
 const base=await crypt.subtle.importKey('raw',new TextEncoder().encode(passphrase),'PBKDF2',false,['deriveKey']);
 const key=await crypt.subtle.deriveKey({name:'PBKDF2',salt:new Uint8Array(b.salt),iterations:600000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['decrypt']);
 let raw;try{raw=await crypt.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(b.iv)},key,new Uint8Array(b.data));}catch{throw Error('Clave incorrecta o respaldo alterado');}
 const data=JSON.parse(new TextDecoder().decode(raw));
 if(data.format!=='keiko-offline-v512'||!Array.isArray(data.journals)||data.journals.length>100)throw Error('Contenido de respaldo inválido');
 return data.journals;
}
const canonical=v=>v&&typeof v==='object'?(Array.isArray(v)?v.map(canonical):Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]))):v;
export function mergeRecoveredJournal(journal,scope,journals){
 if(!scope?.userId||!scope?.branchId||journal.scope!==scopeKey(scope))throw Error('Cuenta o sede inválida');
 const matches=journals.filter(j=>j.scope===journal.scope);
 if(matches.length!==1||!Array.isArray(matches[0].entries)||matches[0].entries.length>10000)throw Error('Respaldo no corresponde a esta cuenta y sede');
 let out=journal,added=0;
 for(const row of matches[0].entries){
  if(!['offline_cash_sale','offline_action'].includes(row.action)||!/^[-0-9a-f]{36}$/i.test(row.id||'')||row.scope?.userId!==scope.userId||row.scope?.branchId!==scope.branchId||row.data?.userId!==scope.userId||!Number.isFinite(Date.parse(row.createdAt)))throw Error('Operación de respaldo inválida');
  const e=newEntry({scope,action:row.action,data:row.data,id:row.id,now:row.createdAt,projection:row.projection});
  const old=out.entries.find(x=>x.id===e.id);
  if(old){
   if(old.action!==e.action||JSON.stringify(canonical(old.data))!==JSON.stringify(canonical(e.data)))throw Error('Identificador con datos distintos: no se importó nada');
   continue;
  }
  out=appendEntry(out,{...e,state:'conflict',error:'Recuperada de respaldo: verifica la operación original antes de reintentar'});
  added++;
 }
 return {journal:out,added};
}
export async function importPending(scope,serialized,passphrase,{locks=globalThis.navigator?.locks,mutate=mutateJournal}={}){
 if(!locks?.request)throw Error('Bloqueo seguro no disponible');
 const journals=await decryptPending(serialized,passphrase);
 let added=0;
 await locks.request('keiko-sync:'+scopeKey(scope),()=>mutate(scope,j=>{
  const merged=mergeRecoveredJournal(j,scope,journals);added=merged.added;return merged.journal;
 }));
 return added;
}
