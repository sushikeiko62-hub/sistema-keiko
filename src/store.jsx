/** Estado de interfaz de Keiko. Los cambios del dueño se sincronizan en Supabase con revision. */
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { hayTasaVerificada, obtenerTasaBCV } from './servicios/tasaBCV';
import { SEED } from './seed';
import {supabase,iniciarSesion,cerrarSesion,leerEstadoPropietario,guardarEstadoPropietario} from './servicios/supabase';
import { permisoUsuario } from './permisos';

// Instalación nueva: jamás rellenar ventas, existencias o precios con datos ficticios.
const fresh = () => {
  const base = JSON.parse(JSON.stringify(SEED));
  return { ...base, users: [], products: [], ingredients: [], tables: [],
    orders: [], sessions: [], stockMovements: [], employees: [], employeePurchases: [],
    attendance: [], payroll: [], authorizations: [], trips: [], extraTrips: [], branchStocks: {} };
};

// IDENTIFICADORES: crea códigos locales para nuevos registros.
export const uid = () => {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes=new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6]=(bytes[6]&15)|64;
  bytes[8]=(bytes[8]&63)|128;
  const h=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
};

// FORMATO DE DINERO: muestra importes en dólares de referencia.
export const money = (n) => `$${Number(n || 0).toFixed(2)}`;

// FORMATO DE BOLÍVARES: se usa cuando el sistema muestra la tasa BCV y cobros en Bs.
export const moneyBs = (n) => `${Number(n || 0).toFixed(2)} Bs`;

// TOTAL DEL PEDIDO: suma precio por cantidad de cada producto.
export const orderTotal = (o) => o.items.reduce((s, i) => s + i.price * i.qty, 0);

// MÉTODOS EN BOLÍVARES: estos se convierten usando la tasa BCV configurada.
export const isBsMethod = (method) => ['Punto de venta', 'Pago móvil', 'Transferencia', 'Efectivo Bs'].includes(method);

// CONVERSIÓN A USD: el prototipo guarda todos los totales internos en USD equivalentes.
export const toUsd = (amount, method, rate) => isBsMethod(method) ? Number(amount || 0) / Number(rate || 1) : Number(amount || 0);

// CONVERSIÓN A BS: sirve para mostrar referencias y calcular vuelto.
export const toBs = (usd, rate) => Number(usd || 0) * Number(rate || 1);
// En la demo, cada sede mantiene sus cantidades independientes.
export const stockOf = (db, ingredientId, branchId=db.settings.activeBranchId||'central') =>
  branchId==='central' ? Number(db.ingredients.find(i=>i.id===ingredientId)?.stock||0) : Number(db.branchStocks?.[branchId]?.[ingredientId]||0);
export function changeStock(db, ingredientId, branchId, delta){
  const previous=stockOf(db,ingredientId,branchId);
  if(previous + delta < -0.000001)throw Error('Inventario insuficiente');
  if(branchId==='central')db.ingredients.find(i=>i.id===ingredientId).stock=Number((previous+delta).toFixed(4));
  else {db.branchStocks[branchId] ||= {};db.branchStocks[branchId][ingredientId]=Number((previous+delta).toFixed(4));}
}


// PERMISOS: controla las secciones visibles para cada rol en esta demo.
export const canAccess = (user, page) => permisoUsuario(user, page);

// OPCIONES DE COBRO disponibles en la caja.
export function paymentOptions() {
  return ['Punto de venta', 'Pago móvil', 'Transferencia', 'Efectivo Bs', 'Efectivo USD', 'Zelle'];
}

// RESUMEN DE PAGO: devuelve un texto legible para mostrar pagos mixtos.
export function describePayments(payments = [], rate = 1) {
  if (!payments.length) return 'Sin pagos';
  return payments.map(p => {
    const entered = isBsMethod(p.method)
      ? moneyBs(p.amountEntered)
      : money(p.amountEntered);
    const applied = money(p.amountUsd);
    const change = Number(p.changeUsd || 0) > 0
      ? ` · Vuelto ${isBsMethod(p.method) ? moneyBs(p.changeBs) : money(p.changeUsd)}`
      : '';
    return `${p.method}: ${entered} (aplicado ${applied})${change}`;
  }).join(' · ');
}

// MIGRACIÓN: completa campos nuevos si se detectan datos antiguos.
function normalizeData(data) {
  const base = fresh();
  const merged = structuredClone(data || base);

  merged.settings = {
    ...base.settings,
    ...(merged.settings || {})
  };

  merged.users = merged.users?.length ? merged.users : base.users;
  merged.tables = merged.tables?.length ? merged.tables : base.tables;
  merged.ingredients = merged.ingredients?.length ? merged.ingredients : base.ingredients;
  merged.products = merged.products?.length ? merged.products : base.products;
  merged.orders = merged.orders || [];
  merged.sessions = merged.sessions || [];
  merged.stockMovements = merged.stockMovements || [];
  merged.branchStocks = merged.branchStocks || {};
  merged.authorizations = merged.authorizations || [];
  merged.employees = merged.employees || [];
  merged.employeePurchases = merged.employeePurchases || [];
  merged.attendance = merged.attendance || [];
  merged.payroll = merged.payroll || [];
  merged.trips = merged.trips || [];
  merged.extraTrips = merged.extraTrips || [];
  merged.branches = merged.branches?.length ? merged.branches : [{id:'central',name:'Sucursal principal',active:true}];
  merged.settings.activeBranchId = merged.settings.activeBranchId || 'central';
  for(const u of merged.users){if(!('permissions' in u)) u.permissions = undefined;}
  for(const i of merged.ingredients){if(!('branchId' in i)) i.branchId='central';}
  for(const o of merged.orders){if(!('branchId' in o)) o.branchId='central';}
  for(const m of merged.stockMovements){if(!('branchId' in m)) m.branchId='central';}
  for(const s of merged.sessions){if(!('branchId' in s)) s.branchId='central';}

  // Normaliza nombre del negocio y agrega costo por unidad si no existe.
  if (merged.settings.businessName === 'KOI SUSHI') merged.settings.businessName = 'SUSHI KEIKO';
  // Una tasa manual antigua NO se declara válida hasta sincronizarse con un proveedor.
  if (!hayTasaVerificada(merged.settings)) merged.settings.bsPerUsd = null;

  for (const ingredient of merged.ingredients) {
    if (!('unitCostUsd' in ingredient)) ingredient.unitCostUsd = 0;
    if (!('min' in ingredient)) ingredient.min = 0;
  }

  // Inyecta productos nuevos si no existen todavía.
  const existingIds = new Set(merged.products.map(p => p.id));
  for (const product of base.products) {
    if (!existingIds.has(product.id)) merged.products.push(product);
  }

  return merged;
}

function loadDb(){return normalizeData(fresh());}

const Ctx = createContext(null);

export const useApp = () => {
  const ctx = useContext(Ctx);
  if (!ctx) throw Error('AppProvider no disponible');
  return ctx;
};

// ESTADO GENERAL: comparte pedidos, usuarios, caja, inventario y productos entre pantallas.
export function AppProvider({ children }) {
  const [db,setDb]=useState(loadDb);
  const [userId,setUserId]=useState(null);
  const [loading,setLoading]=useState(true);
  const [syncError,setSyncError]=useState('');
  const revision=useRef(null);
  const ready=useRef(false);
  const remoteUser=useRef(null);
  const editVersion=useRef(0);
  const savedVersion=useRef(0);
  const saveQueue=useRef(Promise.resolve());
  useEffect(()=>{
    let mounted=true;
    async function boot(){
      try{
        if(!supabase)throw Error('Configura VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY en Netlify.');
        const {data:{session},error:sessionError}=await supabase.auth.getSession();
        if(sessionError)throw sessionError;
        if(!session){if(mounted)setUserId(null);return;}
        const {data:{user},error}=await supabase.auth.getUser();
        if(error)throw error;
        if(!user){if(mounted)setUserId(null);return;}
        const {data:profile,error:pe}=await supabase.from('profiles').select('id,full_name,role,active,permissions,special_authorization').eq('id',user.id).single();
        if(pe||!profile?.active)throw Error('Usuario sin perfil activo');
        if(profile.role!=='owner')throw Error('El acceso del personal requiere activar las operaciones seguras del servidor; no se cargarán datos de prueba.');
        const remote=await leerEstadoPropietario();
        if(mounted){remoteUser.current=profile;revision.current=remote?.revision??null;setDb(normalizeData(remote?.payload||fresh()));setUserId(user.id);editVersion.current=0;savedVersion.current=0;ready.current=true;}
      }catch(e){if(mounted)setSyncError(e.message)}finally{if(mounted)setLoading(false)}
    }boot();return()=>{mounted=false};
  },[]);
  const [bcvStatus, setBcvStatus] = useState('consultando');
  const [bcvError, setBcvError] = useState('');
  const rateRequest = useRef(null);

  // SINCRONIZACIÓN BCV: consulta la tasa sin simular persistencia local.
  // Si no hay conexión, conserva la última tasa verificada y muestra el aviso de error.
  const syncBcvRate = () => {
    if (rateRequest.current) return rateRequest.current;
    setBcvStatus('consultando');
    setBcvError('');

    const tarea = obtenerTasaBCV()
      .then(({ bsPerUsd, meta }) => {
        setDb(previous => ({
          ...previous,
          settings: { ...previous.settings, bsPerUsd, bcvRateMeta: meta }
        }));
        setBcvStatus('actualizada');
        return { bsPerUsd, meta };
      })
      .catch(error => {
        setBcvStatus('sin-conexion');
        setBcvError(error.message);
        return null;
      })
      .finally(() => { rateRequest.current = null; });

    rateRequest.current = tarea;
    return tarea;
  };

  useEffect(() => {
    syncBcvRate();
    // Se vuelve a consultar periódicamente sin exigir un servidor propio.
    const interval = setInterval(syncBcvRate, 30 * 60 * 1000);
    const onFocus = () => syncBcvRate();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, []);
  // Las escrituras se serializan; cada operación usa control optimista de revisión.
  // No se crea ningún registro remoto al iniciar sesión ni durante la hidratación.
  const safePayload = state => ({
    ...state, users: (state.users||[]).map(({password,...safeUser}) => safeUser)
  });
  useEffect(()=>{
    if(!ready.current || !userId || editVersion.current<=savedVersion.current)return;
    const version=editVersion.current;
    const snapshot=safePayload(db);
    const timer=setTimeout(()=>{
      saveQueue.current=saveQueue.current.then(async()=>{
        if(!ready.current || version<=savedVersion.current)return;
        try {
          revision.current=await guardarEstadoPropietario(snapshot,revision.current);
          savedVersion.current=version;
          setSyncError('');
        } catch(e) {
          ready.current=false; // Bloquea nuevos cambios hasta resolver el conflicto.
          setSyncError('GUARDADO BLOQUEADO: cambios no sincronizados. '+e.message+' No sigas operando; recarga y verifica la información.');
        }
      });
    },500);
    return()=>clearTimeout(timer);
  },[db,userId]);
  // Refresca cambios de otras cajas o pedidos QR cuando no hay ediciones sin guardar.
  useEffect(()=>{
    if(!supabase || !userId)return;
    let cancelled=false;
    let fetching=false;
    const refresh=async()=>{
      if(cancelled || fetching || !ready.current || editVersion.current!==savedVersion.current)return;
      fetching=true;
      try{
        const remote=await leerEstadoPropietario();
        if(!cancelled && ready.current && editVersion.current===savedVersion.current
            && remote?.revision!=null && remote.revision!==revision.current){
          revision.current=remote.revision;
          setDb(normalizeData(remote.payload));
        }
      }catch(e){
        if(!cancelled && ready.current)setSyncError('No se pudieron recibir los cambios de otros equipos: '+e.message);
      }finally{fetching=false;}
    };
    refresh();
    const timer=setInterval(refresh,4000);
    return()=>{cancelled=true;clearInterval(timer);};
  },[userId]);
  const update=fn=>{
    if(!ready.current || remoteUser.current?.role!=='owner')throw Error('No se puede modificar información sin sesión de dueño y sincronización activa.');
    editVersion.current+=1;
    setDb(prev=>{ const draft=structuredClone(prev); return fn(draft) ?? draft; });
  };
  const user=userId&&remoteUser.current?{
    id:remoteUser.current.id,name:remoteUser.current.full_name||'Empleado',
    role:remoteUser.current.role,active:remoteUser.current.active,
    permissions:remoteUser.current.permissions||[],specialAuthorization:remoteUser.current.special_authorization
  }:null;
  const login=async(email,password)=>{
    setSyncError('');
    const profile=await iniciarSesion(email,password);
    if(profile.role!=='owner') {
      await cerrarSesion();
      throw Error('La sesión del personal necesita operaciones servidor habilitadas. No se permitirá trabajar con datos ficticios.');
    }
    const remote=await leerEstadoPropietario();
    remoteUser.current=profile;revision.current=remote?.revision??null;
    editVersion.current=0;savedVersion.current=0;
    setDb(normalizeData(remote?.payload||fresh()));ready.current=true;setUserId(profile.id);
    return true;
  };
  const logout=async()=>{
    // Al cerrar sesión se vacía cualquier cola de escrituras antes de destruir la sesión.
    await saveQueue.current;
    if(ready.current && editVersion.current>savedVersion.current){
      try {
        revision.current=await guardarEstadoPropietario(safePayload(db),revision.current);
        savedVersion.current=editVersion.current;
      }catch(e){
        setSyncError('No se pudo guardar antes de salir: '+e.message);
        throw e;
      }
    }
    ready.current=false;
    await cerrarSesion();
    remoteUser.current=null;revision.current=null;setUserId(null);setDb(loadDb());
  };
  const validateManager=()=>null;
  const authorize=()=>false; // Autorizaciones requieren verificación de credenciales en servidor.
  const activeSession=db.sessions.find(s=>!s.closedAt&&s.branchId===(db.settings.activeBranchId||'central'));

  // CREAR PEDIDO: lo registra como pendiente de pago.
  const submitOrder = (items, origin, tableId, customer, address) => {
    if (!items.length) throw Error('El carrito está vacío');
    const order = {
      id: uid(),
      items: structuredClone(items),
      origin,
      tableId,
      customer,
      address,
      status: 'pending',
      createdAt: new Date().toISOString(),
      version: 1,
      branchId: db.settings.activeBranchId || 'central'
    };
    update(s => ({ ...s, orders: [order, ...s.orders] }));
    return order;
  };

  // EDITAR PEDIDO: permite cambios solo mientras esté pendiente.
  const editOrder = (id, items) => {
    if (!items.length) throw Error('El pedido debe contener productos');
    update(s => {
      const o = s.orders.find(o => o.id === id);
      if (!o || o.status !== 'pending') throw Error('Pedido bloqueado');
      o.items = structuredClone(items);
      o.version++;
      return s;
    });
  };

  // CANCELAR PEDIDO: desactiva órdenes aún no pagadas y conserva el historial.
  const cancelOrder = (id, reason) => update(s => {
    const o = s.orders.find(o => o.id === id);
    if (!o || o.status !== 'pending') throw Error('Solo se pueden cancelar pedidos sin pagar');
    o.status = 'cancelled';
    o.cancelledBy = user?.name || 'Cliente';
    o.cancelReason = reason;
    o.version++;
    return s;
  });

  // CONFIRMAR PAGO: registra el cobro mixto, aplica vuelto y descuenta ingredientes según receta.
  const payOrder = (id, payments) => {
    const order = db.orders.find(o => o.id === id);
    if (!order || order.status !== 'pending') return 'El pedido ya no está pendiente.';
    if(order.branchId !== (db.settings.activeBranchId||'central'))return 'La comanda pertenece a otra sucursal.';
    if (!canAccess(user,'ventas')) return 'No autorizado.';
    if (!activeSession) return 'Debes abrir caja antes de cobrar.';
    if (payments.some(p => isBsMethod(p.method)) && !hayTasaVerificada(db.settings)) {
      return 'No hay tasa BCV verificada. Conéctate a internet y actualízala antes de cobrar en bolívares.';
    }

    if (!payments.length) return 'Debes agregar al menos una forma de pago.';

    const paymentTotalUsd = payments.reduce((s, p) => s + Number(p.amountUsd || 0), 0);
    if (payments.some(p => !Number.isFinite(Number(p.amountUsd)) || Number(p.amountUsd) <= 0)) {
      return 'Todos los pagos deben ser válidos.';
    }
    if (Math.abs(paymentTotalUsd - orderTotal(order)) > 0.01) {
      return 'La suma aplicada de los pagos debe coincidir con el total del pedido.';
    }

    const required = new Map();
    let estimatedRecipeCostUsd = 0;
    for (const item of order.items) {
      const product = db.products.find(p => p.id === item.productId);
      for (const rec of product?.recipe || []) {
        required.set(rec.ingredientId, (required.get(rec.ingredientId) || 0) + rec.quantity * item.qty);
        const insumo = db.ingredients.find(ingredient => ingredient.id === rec.ingredientId);
        estimatedRecipeCostUsd += Number(rec.quantity || 0) * Number(item.qty || 0) * Number(insumo?.unitCostUsd || 0);
      }
    }

    for (const [ingredientId, amount] of required) {
      const ingredient = db.ingredients.find(i => i.id === ingredientId);
      if (!ingredient || stockOf(db,ingredientId,order.branchId) + 1e-8 < amount) {
        return `Inventario insuficiente: ${ingredient?.name || ingredientId}`;
      }
    }

    update(s => {
      const target = s.orders.find(o => o.id === id);
      if (!target || target.status !== 'pending') throw Error('Pedido modificado');

      for (const [ingredientId, qty] of required) {
        const ingredient = s.ingredients.find(i => i.id === ingredientId);
        changeStock(s, ingredientId, target.branchId, -qty);
        s.stockMovements.unshift({
          id: uid(),
          at: new Date().toISOString(),
          ingredientId,
          qty: -qty,
          reason: `Venta #${target.id.slice(-6)}`,
          by: user.name,
          branchId: target.branchId
        });
      }

      target.status = 'approved';
      target.paidAt = new Date().toISOString();
      target.payments = payments;
      target.payMethod = payments.length > 1 ? 'Mixto' : payments[0]?.method;
      target.rateSnapshot = hayTasaVerificada(s.settings) ? { bsPerUsd: s.settings.bsPerUsd, ...s.settings.bcvRateMeta } : null;
      // Congela el costo aproximado de ingredientes en el momento del cobro.
      // Si la receta cambia después, este dato histórico se conserva.
      target.estimatedRecipeCostUsd = Number(estimatedRecipeCostUsd.toFixed(2));
      target.estimatedGrossMarginUsd = Number((orderTotal(target) - estimatedRecipeCostUsd).toFixed(2));
      target.cashierId = user.id;
      target.version++;
      return s;
    });

    return null;
  };

  // ESTADOS: controla la transición de la preparación y la entrega.
  const setStatus = (id, status) => update(s => {
    const o = s.orders.find(x => x.id === id);
    if (!o || !user) return s;
    const inKitchen = canAccess(user,'cocina');
    const inCash = canAccess(user,'ventas');

    if (o.status === 'approved' && status === 'preparing' && inKitchen) {
      o.status = 'preparing';
    } else if (o.status === 'preparing' && status === 'ready' && inKitchen) {
      o.status = 'ready';
      o.readyAt = new Date().toISOString();
    } else if (o.status === 'ready' && status === 'delivered' && inCash) {
      o.status = 'delivered';
      o.deliveredAt = new Date().toISOString();
      o.deliveredBy = user.name;
    }
    return s;
  });

  return <Ctx.Provider value={{ db, user, login, logout, update, submitOrder, editOrder, cancelOrder, payOrder, setStatus, activeSession, validateManager, authorize, syncBcvRate, bcvStatus, bcvError, loading, syncError }}>
    {children}
  </Ctx.Provider>;
}

export function addIngredient(s, ingredient) {
  s.ingredients.push(ingredient);
  return s;
}

export function upsertProduct(s, product) {
  const idx = s.products.findIndex(p => p.id === product.id);
  if (idx >= 0) s.products[idx] = product;
  else s.products.push(product);
  return s;
}
