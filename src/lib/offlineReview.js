import {scopeKey,firstPending,setJournalEntry,readJournal} from './offlineJournal.js';
export async function reviewRpc(client,name,args){
 const {data,error,status}=await client.rpc(name,args);
 if(error)throw Object.assign(Error(error.message),{code:error.code,status});
 return data;
}
const args=row=>({p_id:row.id,p_kind:row.action,p_request:row.data});
export async function reviewPending({scope,client,submit=false,refreshCloud,stillActive=()=>true,locks=globalThis.navigator?.locks,read=readJournal,patch=setJournalEntry}){
 if(!locks?.request)throw Error('Bloqueo seguro no disponible');
 return locks.request('keiko-sync:'+scopeKey(scope),async()=>{
  const journal=await read(scope),row=firstPending(journal);
  if(!row||row.state!=='conflict'||!stillActive())return journal;
  const result=await reviewRpc(client,submit?'keiko_offline_review_submit':'keiko_offline_review_status',submit?{...args(row),p_error:row.error||'Revisión solicitada'}:args(row));
  if(result?.requestId!==row.id||!stillActive())throw Error('La revisión no corresponde a esta operación');
  if(result.state==='posted'){
   if(!await refreshCloud()||!stillActive())throw Error('No se pudo verificar la nube');
   await patch(scope,row.id,{state:'synced',error:null,reviewState:'posted'});
  }else if(result.state==='manual_resolved'){
   // Separate audited disposition; never call a manually resolved operation "posted".
   if(!result.reviewerId||!result.note||!result.evidence)throw Error('Decisión incompleta');
   await patch(scope,row.id,{state:'manual_resolved',error:null,reviewState:result.state,reviewerId:result.reviewerId,resolutionNote:result.note,resolutionEvidence:result.evidence});
  }else if(result.state==='retry_allowed'){
   await patch(scope,row.id,{state:'pending',error:null,reviewState:result.state});
  }else if(result.state==='open'){
   await patch(scope,row.id,{reviewState:'open',error:'En revisión del dueño. No repitas la operación.'});
  }else if(result.state!=='not_submitted')throw Error('Estado de revisión desconocido');
  return read(scope);
 });
}
