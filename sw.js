/* Gwada Km : cache du navigateur, pour rouvrir le site vite et hors ligne.
   Rien n'est téléchargé d'avance : seul ce que la page a déjà chargé est gardé.
   - fichiers de données (adresse terminée par ?v=…) et polices : pris dans le cache s'ils y sont, sinon sur le réseau ;
   - page, prix du mois et le reste : réseau d'abord ; si le réseau met trop de temps ou manque, la copie gardée. */
const C='gwada-km',KEEP=["routes.json?v=a8645db35a", "vehicules.json?v=783a410fb5", "sol.json?v=236aa16759", "sol2.json?v=3e0eff00e1", "reperes2.json?v=f584a5be77", "relief.webp?v=49f419aed2"];
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const k of await caches.keys())if(k!==C)await caches.delete(k);
  const c=await caches.open(C);
  for(const r of await c.keys()){const u=new URL(r.url);if(u.search.startsWith('?v=')&&!KEEP.includes(u.pathname.split('/').pop()+u.search))await c.delete(r)}
  await self.clients.claim()})()));
const put=async(req,res)=>{if(res&&res.ok&&res.type==='basic'){const c=await caches.open(C);await c.put(req,res.clone())}return res};
const cacheFirst=async req=>{const c=await caches.open(C),hit=await c.match(req);return hit||put(req,await fetch(req))};
const netFirst=async(e,ms)=>{const req=e.request,c=await caches.open(C),hit=await c.match(req,{ignoreSearch:req.mode==='navigate'}),net=fetch(req).then(r=>put(req,r));
  if(!hit)return net;
  e.waitUntil(net.catch(()=>{}));
  return Promise.race([net.then(r=>r.ok?r:hit,()=>hit),new Promise(r=>setTimeout(()=>r(hit),ms))])};
self.addEventListener('fetch',e=>{const req=e.request,u=new URL(req.url);
  if(req.method!=='GET'||u.origin!==self.location.origin)return;
  if(u.search.startsWith('?v=')||u.pathname.includes('/fonts/'))e.respondWith(cacheFirst(req));
  else e.respondWith(netFirst(e,req.mode==='navigate'?4000:6000))});
