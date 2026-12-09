import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
const base='http://127.0.0.1:4176',api='https://keiko-qa.invalid';
const id='00000000-0000-4000-8000-000000000002';
const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Caracas',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
const get=t=>date.find(x=>x.type===t).value,day=[get('year'),get('month'),get('day')].join('-');
const user={id,email:'cashier@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:new Date().toISOString()};
const jwt=[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:id,aud:'authenticated',role:'authenticated',exp:Math.floor(Date.now()/1000)+3600,session_id:'00000000-0000-4000-8000-000000000012'})).toString('base64url'),'fixture-signature'].join('.');
const profile={id,username:user.email,full_name:'Cajera QA',role:'cashier',active:true,permissions:['ventas','caja'],branch_id:'central'};
const payload={settings:{businessName:'Keiko QA',bsPerUsd:300,bcvRateMeta:{moneda:'EUR',consultadoEn:new Date().toISOString(),fechaVigencia:day}},branches:[{id:'central',name:'Central QA',active:true}],workSession:{userId:id,branchId:'central',mode:'worker',day},products:[{id:'p',name:'Roll QA offline',category:'Rolls',price:12,available:true}],sessions:[{id:'shift',branchId:'central',openedBy:id,openedAt:new Date(Date.now()-3600000).toISOString(),openingBs:0,openingUsd:35,movements:[]}],orders:[],tables:[],ingredients:[],trips:[],extraTrips:[],stockMovements:[],branchStocks:{},authorizations:[],employees:[],employeePurchases:[],attendance:[],payroll:[],inventoryClosings:[],fxTrades:[],suppliers:[],expenses:[],employeeAdvances:[]};
let disconnected=false,commits=0;const receipts=new Map();
const browser=await chromium.launch({headless:true});
try{
 const ctx=await browser.newContext();
 await ctx.route('https://**/*',async r=>{
  const u=new URL(r.request().url()),path=u.pathname;
  if(u.origin!==api||disconnected)return r.abort('internetdisconnected');
  const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS','content-type':'application/json'};
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:cors,body:''});
  const reply=(value,status=200)=>r.fulfill({status,headers:cors,body:JSON.stringify(value)});
  if(path==='/auth/v1/token')return reply({access_token:jwt,refresh_token:'fixture-refresh',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user});
  if(path==='/auth/v1/user')return reply(user);
  if(path==='/rest/v1/profiles')return reply([profile]);
  if(path==='/rest/v1/rpc/keiko_operator_snapshot')return reply({payload,revision:1+commits});
  if(path==='/rest/v1/rpc/keiko_offline_cash_sale'){
   const arg=r.request().postDataJSON();const key=arg.p_request_id;
   assert.equal(arg.p_data.userId,id);assert.equal(arg.p_data.quote.changeUsdCents,800);
   if(!receipts.has(key)){
    commits++;
    const order={id:'confirmed-'+key,offlineRequestId:key,cashierId:id,branchId:'central',status:'approved',items:[{productId:'p',name:'Roll QA offline',price:12,qty:1}],createdAt:new Date().toISOString(),paidAt:new Date().toISOString(),origin:'local'};
    payload.orders.push(order);receipts.set(key,{revision:1+commits,result:order});
   }
   return reply(receipts.get(key));
  }
  return reply({message:'Unexpected QA route: '+path},404);
 });
 const p=await ctx.newPage();p.on('dialog',d=>d.accept());
 await p.goto(base+'/ventas');await p.evaluate(()=>navigator.serviceWorker.ready);await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
 await p.getByLabel('Correo de Supabase').fill(user.email);
 await p.getByLabel('Contraseña',{exact:true}).fill('fixture-password');
 await p.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
 await p.getByRole('heading',{name:'Punto de venta'}).waitFor({timeout:45000});
 await p.getByText('Conectado a la nube · 0 pendientes',{exact:true}).waitFor();
 disconnected=true;await ctx.setOffline(true);
 await p.getByText('Sin conexión a Supabase · 0 pendientes',{exact:true}).waitFor({timeout:30000});
 await p.getByRole('button',{name:'Agregar Roll QA offline'}).click();
 await p.getByLabel('Efectivo USD recibido').fill('20');
 await p.getByRole('button',{name:'Guardar venta en este equipo'}).click();
 await p.getByText(/Guardada en este equipo:/).waitFor();
 await p.getByText('Sin conexión a Supabase · 1 pendientes',{exact:true}).waitFor();
 await p.reload({waitUntil:'domcontentloaded'});
 await p.getByRole('heading',{name:'Punto de venta'}).waitFor({timeout:45000});
 await p.getByText('Sin conexión a Supabase · 1 pendientes',{exact:true}).waitFor({timeout:45000});
 await p.getByRole('button',{name:'Agregar Roll QA offline'}).waitFor();
 assert.equal(commits,0);
 disconnected=false;await ctx.setOffline(false);
 await p.getByText('Conectado a la nube · 0 pendientes',{exact:true}).waitFor({timeout:45000});
 assert.equal(commits,1);
 await p.reload();await p.getByText('Conectado a la nube · 0 pendientes',{exact:true}).waitFor({timeout:45000});assert.equal(commits,1);
 console.log('PASS: actual compiled POS, mocked Supabase login and RPC, offline cash sale, reload, prior cashier recovery, reconnect and one receipt');
}finally{await browser.close();}
