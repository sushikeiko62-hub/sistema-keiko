// Real browser + actual Supabase JS client. All Auth/RPC HTTP responses are fake; no external network.
import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
const base='http://127.0.0.1:4174', api='https://keiko-qa.invalid';
const cashier='00000000-0000-4000-8000-000000000002', manager='00000000-0000-4000-8000-000000000006';
const user=(id,email)=>({id,email,aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:'2026-12-08T00:00:00Z'});
const token=(id)=>[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:id,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'fake-signature'].join('.');
const ctoken=token(cashier),mtoken=token(manager);
const calls=[];
const browser=await chromium.launch({headless:true});
try{
 const ctx=await browser.newContext();
 await ctx.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin===base)return route.continue();
   if(url.origin!==api)return route.abort();
   const method=req.method(),auth=req.headers().authorization||'',path=url.pathname;
   calls.push({path,method,auth});
   const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS','content-type':'application/json'};
   const respond=(obj,status=200)=>route.fulfill({status,headers:cors,body:JSON.stringify(obj)});
   if(method==='OPTIONS')return route.fulfill({status:204,headers:cors,body:''});
   if(path==='/auth/v1/token'){
      const body=req.postDataJSON();
      if(body.password!=='fixture-password')return respond({message:'Invalid login credentials',error:'invalid_grant',error_description:'Invalid login credentials'},400);
      const id=body.email==='cashier@example.invalid'?cashier:manager;
      return respond({access_token:id===cashier?ctoken:mtoken,refresh_token:'refresh-'+id,expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user:user(id,body.email)});
   }
   if(path==='/auth/v1/user')return respond(auth.includes(ctoken)?user(cashier,'cashier@example.invalid'):user(manager,'manager@example.invalid'));
   if(path==='/rest/v1/profiles')return respond([{role:'manager',active:true,permissions:['sales_edit','sales_cancel','sales_discount']}]);
   if(path==='/rest/v1/rpc/keiko_operate')return respond({result:{id:'test',status:'cancelled'},revision:2});
   if(path==='/auth/v1/logout')return route.fulfill({status:204,headers:cors,body:''});
   return respond({message:'Unexpected mock route'},404);
 });
 const page=await ctx.newPage();
 // A blank Vite-served module page avoids mounting the POS while still using its actual Auth code.
 await page.goto(base+'/qa/browser/approval-fixture.html');
 const result=await page.evaluate(async()=>{
   const {supabase}=await import('/src/lib/supabase.js');
   const {executeWithManager}=await import('/src/lib/operatorApi.js');
   const events=[];
   supabase.auth.onAuthStateChange((event)=>events.push(event));
   const login=await supabase.auth.signInWithPassword({email:'cashier@example.invalid',password:'fixture-password'});
   if(login.error)throw login.error;
   const before=(await supabase.auth.getSession()).data.session;
   const baseline=events.length;
   await executeWithManager('manager@example.invalid','fixture-password','cancel_order',{orderId:'test',branchId:'central',reason:'QA'});
   await executeWithManager('manager@example.invalid','fixture-password','edit_order',{orderId:'test',branchId:'central',items:[{productId:'p',qty:1}]});
   let rejected=false;
   try{await executeWithManager('manager@example.invalid','wrong','cancel_order',{orderId:'test',branchId:'central'});}catch{rejected=true;}
   const after=(await supabase.auth.getSession()).data.session;
   return {before:before.user.id,after:after.user.id,sameToken:before.access_token===after.access_token,rejected,events:events.slice(baseline)};
 });
 assert.deepEqual(result,{before:cashier,after:cashier,sameToken:true,rejected:true,events:[]});
 await page.reload();
 const persisted=await page.evaluate(async()=>{const {supabase}=await import('/src/lib/supabase.js');return (await supabase.auth.getSession()).data.session?.user.id;});
 assert.equal(persisted,cashier);
 const logouts=calls.filter(x=>x.path==='/auth/v1/logout'&&x.method==='POST');
 assert.equal(logouts.length,2);
 assert.ok(logouts.every(x=>x.auth==='Bearer '+mtoken));
 console.log('PASS: actual browser Supabase JS cashier session unchanged after manager edit, cancel, wrong credentials and reload; network simulated');
}finally{await browser.close();}
