import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
const base='http://127.0.0.1:4177',api='https://keiko-qa.invalid',token='50000000-0000-4000-8000-000000000001';
const requests=[];
const browser=await chromium.launch({headless:true});
try{
 const ctx=await browser.newContext();
 await ctx.route('https://**/*',async route=>{
   const u=new URL(route.request().url());if(u.origin!==api)return route.abort();
   const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS','content-type':'application/json'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors,body:''});
   const reply=(body,status=200)=>route.fulfill({status,headers:cors,body:JSON.stringify(body)});
   if(u.pathname==='/rest/v1/keiko_public_board')return reply([{business_name:'Keiko QA',whatsapp:'',products:[{id:'p',name:'Roll QA',category:'Rolls',price:10,available:true}],tables:[{id:'t1',name:'Mesa 1',active:true}],orders:[]}]);
   if(u.pathname==='/rest/v1/rpc/keiko_public_lookup_table')return reply({id:'t1',name:'Mesa 1'});
   if(u.pathname==='/rest/v1/rpc/keiko_public_submit_service'){
      const data=route.request().postDataJSON();requests.push(data);return reply({id:'cuenta-1',batchId:'tanda-'+requests.length,status:'pending'});
   }
   return reply({message:'Ruta no prevista: '+u.pathname},404);
 });
 const p=await ctx.newPage();await p.goto(base+'/pedido/'+token);
 await p.getByText('Haz tu pedido, disfruta y paga al finalizar.',{exact:false}).waitFor();
 await p.getByRole('button',{name:'Agregar Roll QA',exact:true}).click();
 await p.getByRole('textbox',{name:'Observaciones de Roll QA'}).fill('Sin picante');
 await p.getByRole('button',{name:'Agregar Roll QA',exact:true}).click();
 await p.getByRole('textbox',{name:'Observaciones de Roll QA'}).nth(1).fill('Sin camarones');
 await p.getByRole('checkbox',{name:'Para llevar'}).nth(1).check();
 await p.getByRole('button',{name:'Enviar pedido a caja'}).click();
 await p.getByText(/Pedido recibido/).waitFor();
 assert.deepEqual(requests[0].p_items,[{productId:'p',qty:1,note:'Sin picante'},{productId:'p',qty:1,note:'Para llevar — Sin camarones'}]);
 assert.equal(requests[0].p_token,token);
 await p.getByRole('button',{name:'Agregar Roll QA',exact:true}).click();
 await p.getByRole('button',{name:'Enviar pedido a caja'}).click();
 await p.waitForFunction(()=>document.body.textContent.includes('Pedido recibido'));
 assert.equal(requests.length,2);
 assert.notEqual(requests[0].p_receipt,requests[1].p_receipt);
 assert.equal(requests[1].p_items.length,1);
 console.log('PASS: menú QR real compilado, observaciones por línea, para llevar y segundo pedido sin obligar al pago');
}finally{await browser.close();}
