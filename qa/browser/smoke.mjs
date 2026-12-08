// Smoke E2E on local Vite. No real credentials, data or production network.
import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
const base='http://127.0.0.1:4173';
const fixture={settings:{businessName:'KEIKO QA',activeBranchId:'central',bsPerUsd:300,bcvRateMeta:{fuente:'QA',moneda:'EUR',consultadoEn:'2026-12-04T12:00:00Z',fechaVigencia:'2026-12-04'}},branches:[{id:'central',name:'Central QA',active:true},{id:'delivery',name:'Delivery QA',active:true}],users:[{id:'qa-owner',name:'Dueño QA',role:'owner',active:true,branchId:'central'},{id:'qa-cashier',name:'Cajera QA',role:'cashier',active:true,branchId:'central',permissions:['ventas','caja']}],employees:[{id:'qa-employee',name:'Empleado QA',active:true,branchId:'central',salaryBs:700}],products:[{id:'qa-item',name:'Roll QA',description:'Descripción exclusiva QA',category:'Rolls QA',price:12,available:true,recipe:[{ingredientId:'qa-rice',quantity:0.1}]}],ingredients:[{id:'qa-rice',name:'Arroz QA',unit:'kg',stock:10}],orders:[{id:'paid-central',items:[{productId:'i',name:'QA',qty:1,price:10}],status:'delivered',paidAt:'2026-12-04T10:00:00Z',branchId:'central',payments:[]},{id:'paid-delivery',items:[{productId:'i',name:'QA',qty:1,price:20}],status:'delivered',paidAt:'2026-12-04T11:00:00Z',branchId:'delivery',payments:[]},{id:'qa-order-vuelto',items:[{productId:'qa-item',name:'Producto QA',qty:1,price:12}],origin:'local',status:'pending',createdAt:'2026-12-04T12:00:00Z',branchId:'central'}],sessions:[{id:'qa-old',branchId:'central',openedAt:'2026-11-28T00:00:00Z',closedAt:'2026-11-28T12:00:00Z',countedBs:100,countedUsd:5,movements:[]},{id:'qa-last',branchId:'central',openedAt:'2026-11-29T00:00:00Z',closedAt:'2026-11-29T12:00:00Z',countedBs:750,countedUsd:35,movements:[]},{id:'qa-other',branchId:'delivery',openedAt:'2026-11-30T00:00:00Z',closedAt:'2026-11-30T12:00:00Z',countedBs:900,countedUsd:50,movements:[]}],payroll:[],employeePurchases:[],attendance:[],trips:[],extraTrips:[],stockMovements:[{id:'stock1',ingredientId:'qa-stock',qty:5,reason:'Entrada central QA',branchId:'central',at:'2026-12-04T10:00:00Z'},{id:'stock2',ingredientId:'qa-stock',qty:-1,reason:'Salida delivery QA',branchId:'delivery',at:'2026-12-04T11:00:00Z'}],suppliers:[],expenses:[],employeeAdvances:[]};
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 await context.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort());
 await context.addInitScript(({state,id})=>{if(!localStorage.getItem('sushi-keiko-prototype-v3'))localStorage.setItem('sushi-keiko-prototype-v3',JSON.stringify(state));sessionStorage.setItem('sushi-keiko-user',id);},{state:fixture,id:'qa-owner'});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/gastos');await page.getByLabel('Sede de trabajo').selectOption('central');await page.getByRole('button',{name:'Confirmar sede'}).click();await page.getByRole('heading',{name:'Gastos y compras',exact:true}).waitFor();
 await page.goto(base+'/menu');await page.getByRole('heading',{name:'Gestión del menú'}).waitFor();
 const info=page.locator('details').filter({hasText:'Ver información del producto'}).first();
 await info.locator('summary').click();assert.equal(await info.evaluate(e=>e.open),true);
 await info.getByText('Descripción exclusiva QA',{exact:true}).waitFor();
 await info.getByText(/Arroz QA/).waitFor();await info.locator('summary').click();assert.equal(await info.evaluate(e=>e.open),false);
 await page.goto(base+'/caja');await page.getByRole('heading',{name:'Abrir caja'}).waitFor();
 assert.equal(await page.getByLabel('Efectivo inicial en bolívares').inputValue(),'750');
 assert.equal(await page.getByLabel('Efectivo inicial en USD').inputValue(),'35');
 await page.goto(base+'/ventas');await page.getByText('Sonido siempre habilitado',{exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Activar sonido de pedidos'}).count(),0);
 await page.goto(base+'/gastos');await page.getByRole('heading',{name:'Gastos y compras',exact:true}).waitFor();
 await page.getByLabel('Nombre',{exact:true}).fill('Proveedor QA');
 await page.getByRole('button',{name:'Registrar proveedor'}).click();
 await page.getByText('Proveedor registrado.',{exact:true}).waitFor();
 await page.getByLabel('Proveedor',{exact:true}).selectOption({label:'Proveedor QA'});
 await page.getByLabel('Concepto',{exact:true}).fill('Arroz QA');
 await page.getByLabel('Total',{exact:true}).fill('50');
 await page.getByLabel('Pagado ahora').fill('0');
 await page.getByRole('button',{name:'Guardar gasto'}).click();await page.getByText('Gasto registrado.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Abonar',exact:true}).click();
 await page.getByLabel('Monto',{exact:true}).fill('20');
 await page.getByRole('button',{name:'Confirmar abono'}).click();await page.getByText('Abono registrado.',{exact:true}).waitFor();
 let data=await page.evaluate(()=>JSON.parse(localStorage.getItem('sushi-keiko-prototype-v3')));
 assert.equal(data.expenses[0].balance,3000);
 await page.goto(base+'/comandas');await page.getByRole('heading',{name:'Historial de comandas',exact:true}).waitFor();await page.getByLabel('Estado',{exact:true}).selectOption('delivered');await page.getByRole('button',{name:'Ver detalle',exact:true}).first().click();await page.getByRole('button',{name:'Reimprimir comanda',exact:true}).waitFor();
 await page.goto(base+'/divisas');await page.getByRole('button',{name:'Operación por bolívares',exact:true}).click();await page.getByLabel('Monto en bolívares').fill('100000');await page.getByLabel('Tasa efectiva Bs por 1 USD').fill('500');await page.getByText('Divisas calculadas:',{exact:false}).waitFor();assert.match(await page.getByText('Divisas calculadas:',{exact:false}).innerText(),/200\.00/);
 await page.goto(base+'/gastos');await page.getByRole('button',{name:'Agregar producto a la compra',exact:true}).click();await page.getByRole('button',{name:'Agregar producto a la compra',exact:true}).click();assert.equal(await page.getByLabel('Nombre nuevo',{exact:true}).count(),2);
 await page.goto(base+'/empleados');await page.getByRole('heading',{name:'Personal y asistencia',exact:true}).waitFor();await page.getByRole('heading',{name:'Asistencia semanal',exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:'Nómina semanal y vales',exact:true}).count(),0);assert.equal(await page.getByRole('heading',{name:'Historial de nómina',exact:true}).count(),0);
 await page.goto(base+'/nomina');await page.getByRole('heading',{name:'Nómina semanal',exact:true}).waitFor();
 await page.getByLabel('Empleado',{exact:true}).selectOption({label:'Empleado QA'});
 await page.getByLabel('Moneda del salario').selectOption('VES');await page.getByLabel('Salario semanal Bs').fill('700');
 await page.getByLabel('Días laborables de la semana').fill('7');
 await page.getByRole('button',{name:'Guardar remuneración'}).click();await page.getByText('Remuneración guardada.',{exact:true}).waitFor();
 await page.goto(base+'/vales');await page.getByLabel('Empleado',{exact:true}).selectOption({label:'Empleado QA'});await page.getByLabel('Monto Bs',{exact:true}).fill('100');await page.getByLabel('Motivo',{exact:true}).fill('Vale QA');await page.getByRole('button',{name:'Registrar adelanto'}).click();await page.getByText('Adelanto registrado.',{exact:true}).waitFor();
 await page.goto(base+'/nomina');await page.getByLabel('Empleado',{exact:true}).selectOption({label:'Empleado QA'});await page.getByLabel('Semana de nómina (AAAA-SNN)').fill('2026-S49');await page.getByRole('heading',{name:'Historial de nómina',exact:true}).waitFor();
 await page.getByLabel('Faltas no remuneradas').fill('1');await page.getByLabel('Motivo',{exact:true}).last().fill('Falta QA');
 await page.getByLabel('Adelanto a descontar ahora (Bs)').fill('50');page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Pagar nómina',exact:true}).click();await page.getByText('Nómina liquidada.',{exact:true}).waitFor();await page.getByRole('heading',{name:'Nómina pagada',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Pagar nómina',exact:true}).count(),0);
 data=await page.evaluate(()=>JSON.parse(localStorage.getItem('sushi-keiko-prototype-v3')));assert.equal(data.payroll[0].netBs,550);assert.equal(data.employeeAdvances[0].balance,5000);
 await page.setViewportSize({width:390,height:844});await page.goto(base+'/gastos');await page.getByRole('heading',{name:'Gastos y compras',exact:true}).waitFor();
 for(const [route,title] of [['cuentas-por-pagar','Cuentas por pagar'],['nomina','Nómina semanal'],['vales','Vales y adelantos'],['respaldos','Respaldos y seguridad']]){
  await page.goto(base+'/'+route);await page.getByRole('heading',{name:title,exact:true}).first().waitFor();
 }
 await page.goto(base+'/proveedores');await page.waitForURL('**/gastos');assert.equal(await page.getByRole('button',{name:'Proveedores',exact:true}).count(),0);
 await page.goto(base+'/cuentas-por-pagar');await page.getByText('Arroz QA',{exact:true}).waitFor();
 await page.goto(base+'/vales');await page.getByLabel('Empleado',{exact:true}).selectOption({label:'Empleado QA'});await page.getByRole('heading',{name:'Historial de vales del empleado'}).waitFor();
 assert.deepEqual(errors,[]);
 await page.evaluate(()=>sessionStorage.removeItem('keiko-jornada-v52'));await page.goto(base+'/principal');await page.getByRole('button',{name:'Administrador · sin sede'}).click();await page.getByText('Administración central · ambas sedes',{exact:true}).waitFor();await page.goto(base+'/gastos');await page.getByText('Arroz QA',{exact:true}).waitFor();assert.equal(await page.getByLabel('Sede para operar').count(),0);await page.goto(base+'/sucursal');await page.getByText(/Entrada central QA/).waitFor();await page.getByText(/Salida delivery QA/).waitFor();await page.goto(base+'/reportes');await page.getByText('$30.00',{exact:true}).first().waitFor();await page.getByLabel('Sucursal',{exact:true}).selectOption('delivery');await page.getByText('$20.00',{exact:true}).first().waitFor();await page.getByText(/Los gastos son comunes/).waitFor();await page.getByLabel('Sucursal',{exact:true}).selectOption('central');await page.getByText('$10.00',{exact:true}).first().waitFor();for(const route of ['sucursal','recetas','empleados','nomina','vales','reportes','divisas','usuarios','configuraciones','gastos','cuentas-por-pagar']){await page.goto(base+'/'+route);await page.locator('.work-branch-bar').getByText('Administración central · ambas sedes',{exact:true}).waitFor();assert.equal(await page.getByLabel('Sede para operar').count(),0);assert.equal(await page.getByRole('heading',{name:'Selecciona una sede para operar'}).count(),0);}
 await page.goto(base+'/ventas');await page.getByRole('heading',{name:'Selecciona una sede para operar'}).waitFor();await page.getByLabel('Sede para operar').selectOption('central');await page.getByRole('heading',{name:'Punto de venta'}).waitFor();await page.locator('.order-select').filter({hasText:'#vuelto'}).click();await page.getByRole('heading',{name:'Pago del cliente'}).waitFor();await page.getByLabel('Método',{exact:true}).selectOption('Efectivo USD');await page.getByLabel('Monto recibido (USD)').fill('20');assert.equal(await page.getByTestId('vuelto-usd').innerText(),'$8.00');assert.equal(await page.getByTestId('vuelto-bs').innerText(),'2400.00 Bs');await page.setViewportSize({width:850,height:800});await page.getByRole('button',{name:'Abrir o cerrar menú'}).click();await page.getByRole('button',{name:'Gastos y compras',exact:true}).waitFor({state:'visible'});await page.getByRole('button',{name:'Gastos y compras',exact:true}).click();await page.getByRole('heading',{name:'Gastos y compras'}).waitFor();
 assert.deepEqual(errors,[]);await context.close();
 const cashier=await browser.newContext();await cashier.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort());
 await cashier.addInitScript(({state,id})=>{localStorage.setItem('sushi-keiko-prototype-v3',JSON.stringify(state));sessionStorage.setItem('sushi-keiko-user',id);},{state:fixture,id:'qa-cashier'});
 const p=await cashier.newPage();await p.goto(base+'/gastos');assert.equal(await p.getByRole('button',{name:'Administrador · sin sede'}).count(),0);await p.getByLabel('Sede de trabajo').selectOption('delivery');await p.getByRole('button',{name:'Confirmar sede'}).click();await p.waitForURL('**/ventas');await p.locator('.work-branch-bar').getByText('Delivery QA',{exact:true}).waitFor();assert.equal(await p.getByRole('heading',{name:'Gastos y compras',exact:true}).count(),0);await p.evaluate(()=>sessionStorage.removeItem('keiko-jornada-v52'));await p.goto(base+'/ventas');await p.getByLabel('Sede de trabajo').selectOption('central');await p.getByRole('button',{name:'Confirmar sede'}).click();await p.locator('.work-branch-bar').getByText('Central QA',{exact:true}).waitFor();
 for(const route of ['tecnico','proveedores','cuentas-por-pagar','nomina','vales','respaldos']){await p.goto(base+'/'+route);await p.waitForURL('**/ventas');}
 await cashier.close();console.log('E2E local: gastos, abonos, nómina, vales, vista móvil y bloqueo de rutas aprobados');
}finally{await browser.close();}
