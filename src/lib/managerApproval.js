// Authentication for a single approval never uses the cashier's Auth client or browser storage.
export async function withApproval({url,key,email,password,fetcher=fetch},perform){
  const root=url.replace(/\/$/,'');
  const headers={apikey:key,'Content-Type':'application/json'};
  const response=await fetcher(root+'/auth/v1/token?grant_type=password',{method:'POST',headers,body:JSON.stringify({email:email.trim(),password}),cache:'no-store'});
  if(!response.ok)throw Error('Credenciales no válidas');
  const session=await response.json();
  if(!session.access_token||!session.user?.id)throw Error('No se confirmó la cuenta autorizadora');
  const secured={...headers,Authorization:'Bearer '+session.access_token};
  const call=async(path,options={})=>{
    const r=await fetcher(root+path,{...options,headers:secured,cache:'no-store'});
    if(!r.ok){const error=await r.json().catch(()=>({}));throw Error(error.message||error.msg||'Operación no autorizada');}
    return r.json();
  };
  try{return await perform(call,session.user.id);}
  finally{
    // Revoke ONLY the temporary authorizer session, with its own token.
    await fetcher(root+'/auth/v1/logout?scope=local',{method:'POST',headers:secured,cache:'no-store'}).catch(()=>{});
  }
}
