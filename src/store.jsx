import {redondearBs,tasaOperativaBs} from './lib/redondeoBs';
/**
 * LÓGICA Y DATOS LOCALES (store.jsx)
 * Mantiene una copia de la información en localStorage.
 * IMPORTANTE: localStorage NO sincroniza otros equipos ni es almacenamiento seguro.
 */
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { hayTasaVerificada, obtenerTasaBCV } from './servicios/tasaBCV';
import { SEED } from './seed';
import { permisoUsuario } from './permisos';
import { supabase, cloudConfigured } from './lib/supabase';
import { fetchOwnerContext, readCloudState, selectCloudJornada, commitCloudState, confirmManagerPassword, withCloudProfiles } from './lib/cloudBridge';
import { needsFullCloudSnapshot } from './lib/pollSnapshot';
import { executeOperation, executeWithManager } from './lib/operatorApi';
import {readJournal,pendingCount,failureKind} from './lib/offlineJournal';
import {rememberCashier,restoreCashier,forgetCashier} from './lib/offlineRecovery';
import {useOfflineCash} from './componentes/OfflineCashPanel';
import {recordProtectedPayment} from './lib/protectedPayment';
import {syncOfflineCashSales} from './lib/offlineCashSync';
const offlineCashQA=import.meta.env.VITE_KEIKO_OFFLINE_QA==='true';
async function ensureNoPendingCash(userId,branchId){
 if(!offlineCashQA||!userId||!branchId)return;
 if(pendingCount(await readJournal({userId,branchId})))throw Error('Hay ventas locales pendientes. Sincroniza en Ventas antes de realizar esta operación.');
}
import {SESSION_KEY, validarJornada, jornadaVigente, conSede, permiteOperacionJornada} from './lib/jornada';

// CLAVES DE ALMACENAMIENTO: esta versión nueva usa otra clave para cargar la demo actualizada.
export const KEY = 'sushi-keiko-prototype-v3';
const LEGACY_KEYS = [
  'sushi-keiko-prototype-v2',
  'sushi-keiko-prototype-v1',
  'koi-sushi-prototype-v1'
];

const fresh = () => JSON.parse(JSON.stringify(SEED));

// IDENTIFICADORES: crea códigos locales para nuevos registros.
export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36);

// FORMATO DE DINERO: muestra importes en dólares de referencia.
export const money = (n) => `$${Number(n || 0).toFixed(2)}`;

// FORMATO DE BOLÍVARES: se usa cuando el sistema muestra la tasa BCV y cobros en Bs.
export const moneyBs = (n) => `${Number(n || 0).toFixed(2)} Bs`;

// TOTAL DEL PEDIDO: suma precio por cantidad de cada producto.
export const orderSubtotal = (o) => Math.round(o.items.reduce((s, i) => s + i.price * i.qty, 0)*100)/100;
export const orderTotal = (o) => {const sub=Math.round(orderSubtotal(o)*100),p=Number(o.discountPercent||0);return (sub-(Number.isInteger(p)&&p>=0&&p<=100?Math.round(sub*p/100):0)+Number(o.customerFeeCents||0))/100;};

// MÉTODOS EN BOLÍVARES: estos se convierten usando la tasa BCV configurada.
export const isBsMethod = (method) => ['Punto de venta', 'Pago móvil', 'Transferencia', 'Efectivo Bs'].includes(method);

// CONVERSIÓN A USD: el prototipo guarda todos los totales internos en USD equivalentes.
export const toUsd = (amount, method, rate) => isBsMethod(method) ? Number(amount || 0) / Number(rate || 1) : Number(amount || 0);

// CONVERSIÓN A BS: sirve para mostrar referencias y calcular vuelto.
export const toBs = (usd, rate) => redondearBs(Number(usd || 0) * (tasaOperativaBs(rate)||1));
// En la demo, cada sede mantiene sus cantidades independientes.
export const stockOf = (db, ingredientId) => Number(db.ingredients.find(i=>i.id===ingredientId)?.stock||0);
export function changeStock(db, ingredientId, branchId, delta){
  const ingredient=db.ingredients.find(i=>i.id===ingredientId);
  if(!ingredient)throw Error('Ingrediente desconocido');
  const previous=stockOf(db,ingredientId);
  if(previous+delta < -0.000001)throw Error('Inventario central insuficiente');
  ingredient.stock=Number((previous+delta).toFixed(4));
}



// PERMISOS: controla las secciones visibles para cada rol en esta demo.
export const canAccess = (user, page) => permisoUsuario(user, page);

// OPCIONES DE COBRO disponibles en la caja.
export function paymentOptions() {
  return ['Punto de venta', 'Pago móvil', 'Transferencia', 'Efectivo Bs', 'Efectivo USD', 'Zelle', 'Zinli'];
}

// RESUMEN DE PAGO: devuelve un texto legible para mostrar pagos mixtos.
export function describePayments(payments = [], rate = 1) {
  if (!payments.length) return 'Sin pagos';
  return payments.map(p => {
    const entered = isBsMethod(p.method)
      ? moneyBs(p.amountEntered)
      : money(p.amountEntered);
    const applied = money(p.amountUsd);
    const change = [Number(p.changeBs||0)>0?'Vuelto entregado en Bs: '+moneyBs(p.changeBs):'',Number(p.changeUsd||0)>0?'Vuelto entregado en USD: '+money(p.changeUsd):''].filter(Boolean).map(x=>' · '+x).join('');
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
  merged.fxTrades = merged.fxTrades || [];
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

function loadDb() {
  try {
    const current = localStorage.getItem(KEY);
    if (current) return normalizeData(JSON.parse(current));

    for (const legacyKey of LEGACY_KEYS) {
      const oldValue = localStorage.getItem(legacyKey);
      if (oldValue) return normalizeData(JSON.parse(oldValue));
    }

    return normalizeData(fresh());
  } catch {
    return normalizeData(fresh());
  }
}

const Ctx = createContext(null);

export const useApp = () => {
  const ctx = useContext(Ctx);
  if (!ctx) throw Error('AppProvider no disponible');
  return ctx;
};

// ESTADO GENERAL: comparte pedidos, usuarios, caja, inventario y productos entre pantallas.
export function AppProvider({ children }) {
  const [rawDb, setDb] = useState(loadDb);
  const [storedJornada,setStoredJornada]=useState(()=>{try{return JSON.parse(sessionStorage.getItem(SESSION_KEY));}catch{return null;}});
  const jornadaRef=useRef(storedJornada);
  const jornadaEpoch=useRef(0);
  const selectingJornada=useRef(false);
  const authEpoch=useRef(0);
  const [cloudState, setCloudState] = useState({ loading: cloudConfigured, ready: false, error: '' });
  const cloudReadyRef = useRef(false);
  const offlineStatusRef=useRef('checking');
  const rememberOffline=async(db,profile,jornada,revision)=>{
    if(!offlineCashQA)return;
    try{await rememberCashier({db,user:db.users.find(u=>u.id===profile?.id),jornada,revision});}catch{/* Cache unavailable: online operations remain valid. */}
  };
  const cloudDbRef = useRef(null);
  const cloudRevisionRef = useRef(0);
  const cloudProfilesRef = useRef([]);
  const cloudOwnerRef = useRef(null);
  const cloudWriteQueue = useRef(Promise.resolve());
  const [bcvStatus, setBcvStatus] = useState('consultando');
  const [bcvError, setBcvError] = useState('');
  const rateRequest = useRef(null);

  // SINCRONIZACIÓN BCV: actualiza la tasa automáticamente y la guarda en localStorage.
  // Si no hay conexión, conserva la última tasa verificada y muestra el aviso de error.
  const syncBcvRate = () => {
    // La tasa compartida solo la actualiza el dueño; el personal lee el valor de Supabase.
    if (cloudConfigured && cloudOwnerRef.current?.role !== 'owner') {
      setBcvStatus('centralizada');
      return Promise.resolve(null);
    }
    if (rateRequest.current) return rateRequest.current;
    setBcvStatus('consultando');
    setBcvError('');

    const tarea = obtenerTasaBCV()
      .then(({ bsPerUsd, meta }) => {
        if (cloudConfigured) {
          update(state => ({ ...state, settings: { ...state.settings, bsPerUsd, bcvRateMeta: meta } }));
        } else {
          setDb(previous => ({ ...previous, settings: { ...previous.settings, bsPerUsd, bcvRateMeta: meta } }));
        }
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
    if (cloudConfigured && !cloudState.ready) return;
    syncBcvRate();
    // Se vuelve a consultar periódicamente sin exigir un servidor propio.
    const interval = setInterval(syncBcvRate, 30 * 60 * 1000);
    const onFocus = () => syncBcvRate();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [cloudState.ready]);
  const [userId, setUserId] = useState(() => cloudConfigured ? null : sessionStorage.getItem('sushi-keiko-user') || sessionStorage.getItem('koi-user'));

  const user = rawDb.users.find(u=>u.id===userId&&u.active)||null;
  const jornada=jornadaVigente(user,rawDb.branches,storedJornada);
  const db=conSede(rawDb,jornada);
  const guardarJornadaLocal=next=>{
    jornadaRef.current=next||null;
    if(next)sessionStorage.setItem(SESSION_KEY,JSON.stringify(next));
    else sessionStorage.removeItem(SESSION_KEY);
    setStoredJornada(next||null);
  };
  const limpiarJornada=()=>{jornadaEpoch.current++;guardarJornadaLocal(null);};
  const seleccionarJornada=async(mode,branchId=null)=>{
    if(!cloudConfigured){const next=validarJornada(user,rawDb.branches,mode,branchId);guardarJornadaLocal(next);return next;}
    if(selectingJornada.current)throw Error('Ya se está confirmando la jornada.');
    const current=cloudDbRef.current?.users.find(x=>x.id===cloudOwnerRef.current?.id);
    validarJornada(current,cloudDbRef.current?.branches||[],mode,branchId);
    selectingJornada.current=true;
    const epoch=authEpoch.current;
    jornadaEpoch.current++;
    const task=cloudWriteQueue.current.then(async()=>{
      if(epoch!==authEpoch.current||!cloudReadyRef.current)throw Error('Inicia sesión nuevamente.');
      await ensureNoPendingCash(cloudOwnerRef.current?.id,jornadaRef.current?.branchId);
      const next=await selectCloudJornada(mode,branchId);
      if(epoch!==authEpoch.current)throw Error('La sesión cambió.');
      const ok=await fetchCloud();
      if(!ok||JSON.stringify(jornadaRef.current)!==JSON.stringify(next)) {
        if(jornadaRef.current?.userId!==next.userId||jornadaRef.current?.mode!==next.mode||jornadaRef.current?.branchId!==next.branchId||jornadaRef.current?.day!==next.day)throw Error('No se confirmó la sede. Vuelve a seleccionarla.');
      }
      return next;
    });
    cloudWriteQueue.current=task.catch(()=>{});
    try{return await task;}finally{selectingJornada.current=false;}
  };
  useEffect(() => {
    if (!cloudConfigured) localStorage.setItem(KEY, JSON.stringify(rawDb));
  }, [rawDb]);

  const fetchCloud = async () => {
    const epoch=authEpoch.current,workEpoch=jornadaEpoch.current;
    const ctx = await fetchOwnerContext();
    if(epoch!==authEpoch.current||workEpoch!==jornadaEpoch.current)return false;
    if (!ctx) {
      cloudReadyRef.current = false;
      cloudOwnerRef.current = null;
      setUserId(null);
      setCloudState({ loading: false, ready: false, error: '' });
      return false;
    }
    const snapshot = await readCloudState(ctx.current);
    if(epoch!==authEpoch.current||workEpoch!==jornadaEpoch.current)return false;
    if(cloudOwnerRef.current?.id===ctx.current.id&&snapshot.revision<cloudRevisionRef.current)return true;
    cloudProfilesRef.current = ctx.profiles;
    cloudOwnerRef.current = ctx.current;
    cloudDbRef.current = withCloudProfiles(snapshot.payload, ctx.profiles);
    cloudRevisionRef.current = snapshot.revision;
    cloudReadyRef.current = true;
    setDb(cloudDbRef.current);
    guardarJornadaLocal(snapshot.payload.workSession||null);
    setUserId(ctx.user.id);
    setCloudState({ loading: false, ready: true, error: '' });
    await rememberOffline(cloudDbRef.current,ctx.current,snapshot.payload.workSession,snapshot.revision);
    return true;
  };

  useEffect(() => {
    if (!cloudConfigured) return;
    let mounted = true;
    const boot = async () => {
      try { await fetchCloud(); }
      catch (error) {
        if(!mounted)return;
        if(offlineCashQA&&failureKind(error)==='transport'){
          try{
            const epoch=authEpoch.current;
            const {data}=await supabase.auth.getSession();
            const cached=await restoreCashier(data?.session);
            if(cached&&mounted&&epoch===authEpoch.current){
              cloudReadyRef.current=false;cloudDbRef.current=cached.db;cloudRevisionRef.current=cached.revision;
              setDb(cached.db);guardarJornadaLocal(cached.jornada);setUserId(cached.userId);
              setCloudState({loading:false,ready:false,error:'Sin conexión. Solo captura local de efectivo; datos de caja e inventario no actualizados.'});return;
            }
          }catch{/* No valid offline session. */}
        }
        if(mounted)setCloudState({ loading: false, ready: false, error: error.message });
      }
    };
    boot();
    const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        if(offlineCashQA)forgetCashier();
        authEpoch.current++;limpiarJornada();
        cloudReadyRef.current = false;
        cloudOwnerRef.current = null;
        setUserId(null);
        setCloudState({ loading: false, ready: false, error: '' });
      }
      // El login ejecuta fetchCloud directamente después de autenticar.
    });
    return () => { mounted = false; authListener.subscription.unsubscribe(); };
  }, []);

  // Sincronización de lectura desde otros dispositivos: no aplica cambios locales sin confirmar.
  useEffect(() => {
    if (!cloudConfigured || !cloudState.ready) return;
    let active = true;
    let polling = false;
    let lastLegacyFallback = 0;
    const poll = async () => {
      // Una pestana oculta no debe consumir la cuota de Supabase.
      if (document.visibilityState === 'hidden') return;
      if (polling || !cloudReadyRef.current || !cloudOwnerRef.current) return;
      polling = true;
      try {
        const previous = cloudOwnerRef.current,workEpoch=jornadaEpoch.current;
        if (previous.role !== 'owner') {
          const {data:profile,error} = await supabase.from('profiles')
            .select('id,full_name,username,role,permissions,active,branch_id').eq('id',previous.id).maybeSingle();
          if (!active || !cloudReadyRef.current || cloudOwnerRef.current?.id !== previous.id) return;
          if (error) throw error;
          if (!profile?.active) {
            cloudReadyRef.current = false;
            cloudOwnerRef.current = null;
            cloudProfilesRef.current = [];
            setUserId(null);
            await supabase.auth.signOut({scope:'local'}).catch(()=>{});
            setCloudState({loading:false,ready:false,error:'Cuenta inactiva. Contacta al dueño.'});
            return;
          }
          if (JSON.stringify(profile)!==JSON.stringify(previous)) {
            await fetchCloud();
            return;
          }
        }
        // Una revision pequena evita bajar todo el catalogo, incluidas las
        // imagenes base64 (~1.8 MB), en cada comprobacion de cocina/caja.
        const {data: probe, error: probeError} = await supabase.rpc('keiko_operator_poll');
        if (probeError && probeError.code !== 'PGRST202') throw probeError;
        if (probeError?.code === 'PGRST202') {
          // Compatibilidad de despliegue: la base SQL puede actualizarse despues
          // del frontend sin saturar el plan gratuito con snapshots constantes.
          if (Date.now() - lastLegacyFallback < 30000) return;
          lastLegacyFallback = Date.now();
        } else if (!needsFullCloudSnapshot(
          probe,
          cloudRevisionRef.current,
          cloudDbRef.current?.workSession,
          cloudDbRef.current?.deliveryDrivers
        )) return;
        const snapshot = await readCloudState(cloudOwnerRef.current);
        const workChanged=JSON.stringify(snapshot.payload.workSession||null)!==JSON.stringify(cloudDbRef.current?.workSession||null);
        const driversChanged=JSON.stringify(snapshot.payload.deliveryDrivers||[])!==JSON.stringify(cloudDbRef.current?.deliveryDrivers||[]);
        if (!active || (snapshot.revision===cloudRevisionRef.current&&!workChanged&&!driversChanged)) return;
        // La cola y la época evitan sustituir datos de otra jornada aunque la revisión POS no cambie.
        await cloudWriteQueue.current;
        if (!active || workEpoch!==jornadaEpoch.current || !cloudReadyRef.current || cloudOwnerRef.current?.id!==previous.id || snapshot.revision < cloudRevisionRef.current) return;
        if(snapshot.revision===cloudRevisionRef.current&&JSON.stringify(snapshot.payload.workSession||null)===JSON.stringify(cloudDbRef.current?.workSession||null)&&JSON.stringify(snapshot.payload.deliveryDrivers||[])===JSON.stringify(cloudDbRef.current?.deliveryDrivers||[]))return;
        cloudRevisionRef.current = snapshot.revision;
        cloudDbRef.current = withCloudProfiles(snapshot.payload, cloudProfilesRef.current);
        setDb(cloudDbRef.current);
        guardarJornadaLocal(snapshot.payload.workSession||null);
        await rememberOffline(cloudDbRef.current,previous,snapshot.payload.workSession,snapshot.revision);
      } catch (error) {
        if (active) {
          // Ante un fallo de autorización o sesión, no conservar pantallas abiertas.
          if (['42501','PGRST301','PGRST116'].includes(error.code) || /perfil activo|perfil inactivo|sesión inválida|inicia sesión|jwt/i.test(error.message||'')) {
            cloudReadyRef.current=false;cloudOwnerRef.current=null;cloudProfilesRef.current=[];
            setUserId(null);
            await supabase.auth.signOut({scope:'local'}).catch(()=>{});
            setCloudState({loading:false,ready:false,error:'Acceso revocado. Contacta al dueño.'});
          } else setCloudState(s=>({...s,error:error.message}));
        }
      } finally { polling=false; }
    };
    const timer = setInterval(poll, 5000);
    const onFocus = () => { void poll(); };
    const onVisible = () => { if (document.visibilityState === 'visible') void poll(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false; clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [cloudState.ready]);

  // Todas las pantallas usan update; en modo nube cada escritura se confirma en
  // PostgreSQL mediante comparación de revisión para evitar sobrescrituras silenciosas.
  const update = (fn) => {
    if (!cloudConfigured) {
      setDb(prev => {const next=fn(structuredClone(conSede(prev,jornadaRef.current)));return {...next,settings:{...next.settings,activeBranchId:prev.settings.activeBranchId}};});
      return Promise.resolve(true);
    }
    const task = cloudWriteQueue.current.then(async () => {
      if (!cloudReadyRef.current || cloudOwnerRef.current?.role !== 'owner') {
        throw Error('Sesión de propietario no autorizada para guardar.');
      }
      const previous=cloudDbRef.current;
      const j=jornadaVigente(user,previous.branches,jornadaRef.current);
      if(!j)throw Error('Confirma tu jornada antes de guardar.');
      const modified=fn(structuredClone(conSede(previous,j)));
      const next={...modified,settings:{...modified.settings,activeBranchId:previous.settings.activeBranchId}};
      if(next.settings.bsPerUsd===tasaOperativaBs(previous.settings.bsPerUsd)&&JSON.stringify(next.settings.bcvRateMeta)===JSON.stringify(previous.settings.bcvRateMeta))next.settings.bsPerUsd=previous.settings.bsPerUsd;
      const revision = await commitCloudState(cloudRevisionRef.current, next);
      cloudRevisionRef.current = revision;
      cloudDbRef.current = withCloudProfiles(next, cloudProfilesRef.current);
      setDb(cloudDbRef.current);
      setCloudState(s => ({ ...s, error: '' }));
      return true;
    });
    cloudWriteQueue.current = task.catch(() => {});
    return task.catch(async error => {
      try { await fetchCloud(); } catch { /* conservar el error visible */ }
      setCloudState(s => ({ ...s, error: 'No se guardó en la nube: ' + error.message }));
      return false;
    });
  };
  const delegatedWrite=async(rpc,action,data,localMutation)=>{
    if(!cloudConfigured)return update(localMutation);
    const revision=cloudRevisionRef.current,epoch=authEpoch.current;
    const task=cloudWriteQueue.current.then(async()=>{
      if(epoch!==authEpoch.current||!cloudReadyRef.current||!jornadaVigente(user,cloudDbRef.current.branches,jornadaRef.current))throw Error('Confirma tu sesión antes de guardar.');
      await ensureNoPendingCash(user?.id,jornadaRef.current?.branchId);
      const {error}=await supabase.rpc(rpc,{p_action:action,p_data:data,p_expected_revision:revision});
      if(error)throw Error(error.message);
      if(epoch!==authEpoch.current)throw Error('La sesión cambió; vuelve a entrar.');
      await fetchCloud();return true;
    });
    cloudWriteQueue.current=task.catch(()=>{});
    return task;
  };
  const catalogWrite=(action,data,localMutation)=>delegatedWrite('keiko_catalog_write',action,data,localMutation);
  const financeWrite=(action,data,localMutation)=>delegatedWrite('keiko_finance_write',action,data,localMutation);
  const operate = async (action, data = {}, requestId) => {
    if (!cloudConfigured) throw Error('Las operaciones seguras requieren la conexión con Supabase.');
    const task = cloudWriteQueue.current.then(async () => {
      if (!cloudReadyRef.current) throw Error('Inicia sesión antes de operar.');
      const j=jornadaVigente(user,cloudDbRef.current.branches,jornadaRef.current);
      if(!permiteOperacionJornada(user,j,action,data.branchId))throw Error('Selecciona la sede de trabajo autorizada antes de operar.');
      await ensureNoPendingCash(user?.id,j?.branchId);
      if(offlineCashQA&&action==='pay_order'){
        const epoch=authEpoch.current;
        const scope={userId:user.id,branchId:j.branchId};
        const entry=await recordProtectedPayment({user,jornada:j,db:cloudDbRef.current,data,requestId:crypto.randomUUID()});
        const stillActive=()=>epoch===authEpoch.current;
        try{
          await syncOfflineCashSales({scope,client:supabase,stillActive,confirmed:async()=>{if(!await fetchCloud())throw Error('No se pudo comprobar la nube');}});
          const saved=(await readJournal(scope)).entries.find(x=>x.id===entry.id);
          if(saved?.state==='synced'&&stillActive())return {id:data.orderId,status:'approved'};
        }catch{/* The durable payment remains for reconciliation. */}
        throw Error('Cobro guardado para conciliación. No vuelvas a cobrar ni crear otra comanda para este pago.');
      }
      const result = await executeOperation(action, data, requestId);
      await fetchCloud();
      setCloudState(s => ({ ...s, error: '' }));
      return result.result;
    });
    cloudWriteQueue.current = task.catch(() => {});
    try { return await task; }
    catch (error) {
      setCloudState(s => ({ ...s, error: 'Operación rechazada: ' + error.message }));
      throw error;
    }
  };
  const employeePurchaseWithManager = async (email, password, employeeId, items) => {
    await executeWithManager(email,password,'employee_purchase',{employeeId,items:items.map(i=>({productId:i.productId,qty:i.qty})),branchId:db.settings.activeBranchId});
    await fetchCloud();
    return true;
  };
  const cancelWithManager = async (email, password, orderId, reason) => {
    await executeWithManager(email, password, 'cancel_order', { orderId, reason, branchId: db.settings.activeBranchId });
    await fetchCloud();
    return true;
  };
  const editWithManager = async (email,password,orderId,items,version) => {
    await executeWithManager(email,password,'edit_order',{orderId,version,items:items.map(i=>({productId:i.productId,qty:i.qty,note:i.note||''})),branchId:db.settings.activeBranchId});
    await fetchCloud();return true;
  };
  const discountWithManager = async (email,password,orderId,percent,version) => {
    await executeWithManager(email,password,'set_discount_v5',{orderId,percent,version,branchId:db.settings.activeBranchId});
    await fetchCloud();return true;
  };

  // Cuentas reales: el correo y la contraseña se validan en Supabase Auth.
  const login = async (username, password, mode='worker') => {
    authEpoch.current++;limpiarJornada();
    if (!cloudConfigured) {
      if (!import.meta.env.DEV) return false; // Nunca habilitar demo en un build público.
      const found = db.users.find(u => u.active && u.username === username.trim() && u.password === password);
      if (!found) return false;
      if(mode==='admin'){const j=validarJornada(found,rawDb.branches,'admin');jornadaRef.current=j;setStoredJornada(j);sessionStorage.setItem(SESSION_KEY,JSON.stringify(j));}
      setUserId(found.id);
      sessionStorage.setItem('sushi-keiko-user', found.id);
      return true;
    }
    const { error } = await supabase.auth.signInWithPassword({ email: username.trim(), password });
    if (error) { setCloudState(s => ({ ...s, error: error.message })); return false; }
    try {
      const ok=await fetchCloud();if(!ok)return false;
      if(mode==='admin'){
        const u=cloudDbRef.current.users.find(x=>x.id===cloudOwnerRef.current.id);
        validarJornada(u,cloudDbRef.current.branches,'admin');await seleccionarJornada('admin');
      }
      return true;
    }
    catch (e) {
      await supabase.auth.signOut();
      setCloudState({ loading: false, ready: false, error: e.message });
      return false;
    }
  };
  const logout = async () => {
    if(offlineCashQA)forgetCashier();
    authEpoch.current++;limpiarJornada();
    setUserId(null);
    if (cloudConfigured) {
      cloudReadyRef.current = false;
      cloudOwnerRef.current = null;
      await supabase.auth.signOut();
      setCloudState({ loading: false, ready: false, error: '' });
    } else {
      sessionStorage.removeItem('sushi-keiko-user');
      sessionStorage.removeItem('koi-user');
    }
  };

  const validateManager = (username, password) => cloudConfigured ? null : db.users.find(u =>
    u.active && ['owner','admin'].includes(u.role) && u.username === username.trim() && u.password === password) || null;
  const authorize = async (username, password, action, details = {}) => {
    const manager = cloudConfigured
      ? (await confirmManagerPassword(username, password) ? cloudOwnerRef.current : null)
      : validateManager(username, password);
    if (!manager) return false;
    return await update(s => {
      s.authorizations.unshift({ id: uid(), at: new Date().toISOString(), actorId: user?.id,
        managerId: manager.id, action, details });
      return s;
    });
  };
  const activeSession = jornada?.branchId ? db.sessions.find(s => !s.closedAt && s.branchId === jornada.branchId) : null;

  // CREAR PEDIDO: lo registra como pendiente de pago.
  const submitOrder = async (items, origin, tableId, customer, address, phone) => {
    if (!items.length) throw Error('El carrito está vacío');
    const order = {
      id: uid(),
      items: structuredClone(items),
      origin,
      tableId,
      customer,
      address,
      phone,
      status: 'pending',
      createdAt: new Date().toISOString(),
      createdBy:user?.id,
      version: 1,
      branchId: db.settings.activeBranchId || 'central'
    };
    if (cloudConfigured) return operate('create_order', { items: items.map(i => ({ productId: i.productId, qty: i.qty, note: i.note||'' })), origin, tableId, customer, address, phone, branchId: db.settings.activeBranchId });
    const ok = await update(s => ({ ...s, orders: [order, ...s.orders] }));
    if (!ok) throw Error('El pedido no pudo guardarse en la nube.');
    return order;
  };

  // EDITAR PEDIDO: permite cambios solo mientras esté pendiente.
  const editOrder = async (id, items, version) => {
    if (!items.length) throw Error('El pedido debe contener productos');
    if (cloudConfigured) return operate('edit_order', { orderId: id, version, items: items.map(i => ({ productId: i.productId, qty: i.qty, note: i.note||'' })), branchId: db.settings.activeBranchId });
    return update(s => {
      const o = s.orders.find(o => o.id === id);
      if (!o || o.status !== 'pending') throw Error('Pedido bloqueado');
      o.items = structuredClone(items);
      o.version++;
      return s;
    });
  };

  // CANCELAR PEDIDO: desactiva órdenes aún no pagadas y conserva el historial.
  const cancelOrder = (id, reason) => cloudConfigured ? operate('cancel_order', { orderId: id, reason, branchId: db.settings.activeBranchId }) : update(s => {
    const o = s.orders.find(o => o.id === id);
    if (!o || o.status !== 'pending') throw Error('Solo se pueden cancelar pedidos sin pagar');
    o.status = 'cancelled';
    o.cancelledBy = user?.name || 'Cliente';
    o.cancelReason = reason;
    o.version++;
    return s;
  });

  // CONFIRMAR PAGO: registra el cobro mixto, aplica vuelto y descuenta ingredientes según receta.
  const payOrder = async (id, payments, options={}) => {
    const order = db.orders.find(o => o.id === id);
    if (!order || order.status !== 'pending') return 'El pedido ya no está pendiente.';
    if(order.service===true&&(!order.serviceBatches?.length||order.serviceBatches.some(b=>b.status!=='delivered')))return 'Entrega todos los productos antes de cobrar.';
    if(order.branchId !== (db.settings.activeBranchId||'central'))return 'La comanda pertenece a otra sucursal.';
    if (!canAccess(user,'ventas')) return 'No autorizado.';
    if (!activeSession) return 'Debes abrir caja antes de cobrar.';
    if (payments.some(p => isBsMethod(p.method)) && !hayTasaVerificada(db.settings)) {
      return 'No hay tasa BCV verificada. Conéctate a internet y actualízala antes de cobrar en bolívares.';
    }

    if (!payments.length && !(order.discountPercent===100 && order.discountAuthorizedBy && orderTotal(order)===0)) return 'Debes agregar al menos una forma de pago.';

    const paymentTotalUsd = payments.reduce((s, p) => s + Number(p.amountUsd || 0), 0);
    if (payments.some(p => !Number.isFinite(Number(p.amountUsd)) || Number(p.amountUsd) < 0)) {
      return 'Todos los pagos deben ser válidos.';
    }
    if (Math.abs(paymentTotalUsd - orderTotal(order)) > 0.01) {
      return 'La suma aplicada de los pagos debe coincidir con el total del pedido.';
    }

    const required = new Map();
    let estimatedRecipeCostUsd = 0;
    for (const item of order.service===true?[]:order.items) {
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

    if (cloudConfigured) {
      try {
        await operate('pay_order', { orderId: id, ...(order.service===true?{version:order.version}:{}), payments: payments.map(p => ({ method: p.method, amountEntered: p.originalAmountBs??p.amountEntered, reference: p.reference || '' })), collectUsdOnDelivery:!!options.collectUsdOnDelivery, branchId: db.settings.activeBranchId });
        return null;
      } catch (error) { return error.message; }
    }
    const saved = await update(s => {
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

    return saved ? null : 'No se pudo confirmar el cobro en la nube. Verifica antes de reintentar.';
  };

  // ESTADOS: controla la transición de la preparación y la entrega.
  const setStatus = (id, status) => cloudConfigured ? operate('order_status', { orderId: id, status, branchId: db.settings.activeBranchId }) : update(s => {
    const o = s.orders.find(x => x.id === id);
    if (!o || !user) return s;
    const inKitchen = canAccess(user,'cocina');
    const inCash = canAccess(user,'ventas');

    if (o.status === 'approved' && status === 'preparing' && inKitchen) {
      o.status = 'preparing';o.preparingAt=new Date().toISOString();o.preparedBy=user.id;
    } else if (o.status === 'preparing' && status === 'ready' && inKitchen) {
      o.status = 'ready';
      o.readyAt = new Date().toISOString();o.readyBy=user.id;
    } else if (o.status === 'ready' && status === 'delivered' && inCash) {
      o.status = 'delivered';
      o.deliveredAt = new Date().toISOString();
      o.deliveredBy = user.id;
    }
    return s;
  });

  const offline=useOfflineCash({enabled:offlineCashQA&&cloudConfigured,user,jornada,db,refreshCloud:fetchCloud,needsRefresh:!cloudState.ready});
  offlineStatusRef.current=offline.state.status;
  return <Ctx.Provider value={{ offline, db, user, jornada, seleccionarJornada, login, logout, update, catalogWrite, financeWrite, submitOrder, editOrder, cancelOrder, payOrder, setStatus, activeSession, validateManager, authorize, syncBcvRate, bcvStatus, bcvError, cloudState, cloudConfigured, operate, cancelWithManager, discountWithManager, editWithManager, employeePurchaseWithManager, refreshCloud: fetchCloud }}>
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
