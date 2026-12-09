import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true});
const base='http://127.0.0.1:4174';
const scope={userId:'cash',branchId:'central'};
try{
 const ctx=await browser.newContext();
 await ctx.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort());
 const page=await ctx.newPage();
 await page.goto(base+'/qa/browser/approval-fixture.html');
 const captured=await page.evaluate(async()=>{
  const {recordOfflineCashSale}=await import('/src/lib/offlineCashSync.js');
  const {fechaVenezuela}=await import('/src/lib/corteDelivery.js');
  const now=new Date().toISOString();
  return recordOfflineCashSale({user:{id:'cash',role:'cashier',active:true,permissions:['ventas']},jornada:{userId:'cash',branchId:'central',day:fechaVenezuela()},db:{branches:[{id:'central',active:true}],sessions:[{id:'shift',branchId:'central',openedBy:'cash'}],products:[{id:'p',available:true,price:12}],settings:{}},items:[{productId:'p',qty:1}],payments:[{method:'Efectivo USD',amountEntered:20}],requestId:crypto.randomUUID(),now});
 });
 assert.equal(captured.data.quote.changeUsdCents,800);
 await page.reload();
 const result=await page.evaluate(async({scope,id})=>{
  const {loadOfflineCashJournal,syncOfflineCashSales}=await import('/src/lib/offlineCashSync.js');
  const before=await loadOfflineCashJournal(scope);
  const sent=[];let commits=0;const receipts=new Map();let outage=true;
  const client={auth:{getUser:async()=>({data:{user:{id:scope.userId}}})},rpc:async(_name,args)=>{
   sent.push(args.p_request_id);
   if(!receipts.has(args.p_request_id)){commits++;receipts.set(args.p_request_id,{result:{offlineRequestId:id,cashierId:scope.userId,branchId:scope.branchId}});}
   return outage?{error:{message:'Failed to fetch'},status:503}:{data:receipts.get(id)};
  }};
  const failed=await syncOfflineCashSales({scope,client,confirmed:async()=>{}});
  const pending=await loadOfflineCashJournal(scope);
  outage=false;
  const success=await syncOfflineCashSales({scope,client,confirmed:async()=>{}});
  const done=await loadOfflineCashJournal(scope);
  return {before:before.entries[0]?.id,failed:failed.state,pending:pending.entries[0].state,success:success.state,done:done.entries[0].state,commits,sent};
 },{scope,id:captured.id});
 assert.deepEqual(result,{before:captured.id,failed:'transport',pending:'pending',success:'connected',done:'synced',commits:1,sent:[captured.id,captured.id]});
 await page.reload();
 const done=await page.evaluate(async(scope)=>{const {loadOfflineCashJournal}=await import('/src/lib/offlineCashSync.js');return (await loadOfflineCashJournal(scope)).entries[0].state;},scope);
 assert.equal(done,'synced');
 console.log('PASS: IndexedDB real, recarga, pérdida de respuesta, mismo identificador, confirmación persistente (API simulada)');
}finally{await browser.close();}
