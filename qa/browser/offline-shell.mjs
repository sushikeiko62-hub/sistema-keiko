import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true});
try{
 const ctx=await browser.newContext();
 const p=await ctx.newPage();
 await p.goto('http://127.0.0.1:4175/ventas');
 await p.evaluate(()=>navigator.serviceWorker.ready);
 await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
 const assets=await p.evaluate(async()=>{const keys=await caches.keys();const cache=await caches.open(keys.find(k=>k.startsWith('keiko-v512-shell-')));return (await cache.keys()).map(r=>new URL(r.url).pathname);});
 assert.ok(assets.includes('/index.html'));assert.ok(assets.some(x=>x.endsWith('.js')));assert.ok(assets.every(x=>x==='/index.html'||x.startsWith('/assets/')));
 await ctx.setOffline(true);
 await p.reload({waitUntil:'domcontentloaded'});
 await p.getByText('Bienvenido a',{exact:false}).first().waitFor();
 assert.equal(await p.evaluate(()=>navigator.onLine),false);
 console.log('PASS: built shell and assets reload with network disabled; no API cached');
}finally{await browser.close();}
