import {defineConfig,loadEnv} from 'vite';
import react from '@vitejs/plugin-react';
import {createHash} from 'node:crypto';
// The offline QA worker caches compiled static resources only, never API responses.
function offlineShell(){
 return {name:'keiko-offline-shell',apply:'build',generateBundle(_options,bundle){
  const files=Object.keys(bundle).filter(n=>n==='index.html'||n.startsWith('assets/')).map(n=>'/'+n);
  if(!files.includes('/index.html'))files.push('/index.html');
  const version=createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0,20);
  const source=`const CACHE='keiko-v512-shell-${version}';const FILES=${JSON.stringify(files)};
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES))));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const name of await caches.keys())if(name.startsWith('keiko-v512-shell-')&&name!==CACHE)await caches.delete(name);await self.clients.claim();})()));
self.addEventListener('fetch',event=>{const r=event.request,u=new URL(r.url);if(r.method!=='GET'||u.origin!==self.location.origin)return;
if(r.mode==='navigate'){event.respondWith(fetch(r).catch(()=>caches.open(CACHE).then(c=>c.match('/index.html'))));return;}
if(FILES.includes(u.pathname)&&u.pathname.startsWith('/assets/'))event.respondWith(caches.open(CACHE).then(c=>c.match(u.pathname)).then(x=>x||fetch(r)));
});`;
  this.emitFile({type:'asset',fileName:'keiko-offline-sw.js',source});
 }};
}
export default defineConfig(({mode})=>{const env=loadEnv(mode,process.cwd(),'VITE_');return {plugins:[react(),...(env.VITE_KEIKO_OFFLINE_QA==='true'?[offlineShell()]:[])]};});
