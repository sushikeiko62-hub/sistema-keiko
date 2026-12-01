import assert from 'node:assert/strict';
import { chromium } from 'playwright';

// Simula respuestas de Supabase para comprobar que todos los módulos del dueño renderizan.
// No utiliza cuentas reales, contraseñas ni datos financieros.
const browser=await chromium.launch({headless:true});
const userId='00000000-0000-4000-8000-000000000001';
const user={id:userId,email:'prueba@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{provider:'email'},user_metadata:{}};
const profile={id:userId,full_name:'Dueño de prueba',role:'owner',active:true,permissions:[],special_authorization:true};
const base64=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
const jwt=[base64({alg:'HS256',typ:'JWT'}),base64({sub:userId,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600}),'test'].join('.');
const headers={'content-type':'application/json','access-control-allow-origin':'*'};
try {
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/auth/v1/**',async route=>{
   const url=route.request().url();
   if(url.includes('/token'))return route.fulfill({status:200,headers,body:JSON.stringify({
     access_token:jwt,refresh_token:'test-refresh-token',token_type:'bearer',expires_in:3600,user
   })});
   if(url.endsWith('/user'))return route.fulfill({status:200,headers,body:JSON.stringify(user)});
   return route.fulfill({status:200,headers,body:'{}'});
 });
 // Playwright prioriza la última ruta registrada; fallback genérico primero.
 await page.route('**/rest/v1/**',route=>route.fulfill({status:200,headers,body:'[]'}));
 await page.route('**/rest/v1/profiles**',route=>{
   const single=(route.request().headers()['accept']||'').includes('application/vnd.pgrst.object+json');
   return route.fulfill({status:200,headers,body:JSON.stringify(single?profile:[profile])});
 });
 await page.route('**/rest/v1/keiko_app_state**',route=>route.fulfill({status:200,headers,body:JSON.stringify({
   payload:{},revision:0
 })}));
 await page.goto('http://127.0.0.1:4173/',{waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:'Iniciar sesión'}).waitFor({timeout:15000});
 await page.locator('input[type=email]').fill('prueba@example.invalid');
 await page.locator('input[type=password]').fill('contraseña-prueba-sin-uso');
 await page.getByRole('button',{name:'Iniciar sesión'}).click();
 await page.waitForTimeout(1500);
 if(!(await page.locator('.workspace main').count())){
   throw new Error('No se entró al panel: '+(await page.locator('body').innerText()).slice(0,1000)+' | Errores: '+errors.join('; '));
 }
 const routes=['principal','ventas','caja','menu','mesas','cocina','delivery',
   'sucursal','recetas','empleados','consumos','reportes','sucursales','usuarios','configuraciones'];
 for(const r of routes){
   console.log('Probando módulo:',r);
   // La navegación SPA conserva una sesión simulada; no vuelve a pedir credenciales.
   await page.evaluate(path=>{
     history.pushState({},'',path);
     window.dispatchEvent(new PopStateEvent('popstate'));
   },'/'+r);
   await page.waitForTimeout(250);
   if(!(await page.locator('.workspace main').count())){
     throw new Error('No cargó '+r+': '+(await page.locator('body').innerText()).slice(0,850)+' | JS: '+errors.join('; '));
   }
   const state=await page.evaluate(()=>({
     width:window.innerWidth,scroll:document.documentElement.scrollWidth,
     text:document.querySelector('.workspace main')?.innerText.trim()||''
   }));
   assert.ok(state.text.length>0,'Pantalla vacía: '+r);
   assert.ok(state.scroll<=state.width+3,'Desbordamiento horizontal: '+r);
   assert.equal(errors.length,0,'Error JavaScript en '+r+': '+errors.join('; '));
 }
 console.log('Todas las pantallas privadas renderizaron sin errores con sesión simulada.');
} finally { await browser.close(); }
