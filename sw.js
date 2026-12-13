/* Gwada Km. Le premier démarrage en ligne prépare le calcul hors connexion.
   Les données lourdes du catalogue et du relief restent à la demande. */
const C='gwada-km';
const ROOT=new URL(self.registration.scope);
const ROUTES='routes.json?v=a8645db35a';
const OPTIONAL=['sol.json?v=236aa16759','sol2.json?v=3e0eff00e1','reperes2.json?v=f584a5be77',
  'manifest.webmanifest?v=b2','favicon.ico?v=b2','icone-180.png?v=b2',
  'icone-192.png?v=b2','icone-512.png?v=b2','icone-masque-512.png?v=b2',
  ...[400,500,600,700].map(n=>'fonts/barlow-latin-'+n+'-normal.woff2'),
  ...[600,700].map(n=>'fonts/barlow-semi-condensed-latin-'+n+'-normal.woff2')];
const PINNED=new Set([ROUTES,...OPTIONAL,'vehicules.json?v=783a410fb5','relief.webp?v=49f419aed2']
  .map(path=>new URL(path,ROOT).href));
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(C);
  await cache.addAll(['./',ROUTES,'prix.json']);
  await Promise.allSettled(OPTIONAL.map(path=>cache.add(path)));
  await self.skipWaiting();
})()));

self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const cache=await caches.open(C);
  for(const request of await cache.keys()){
    const url=new URL(request.url);
    if(url.href.startsWith(ROOT.href)&&url.search.startsWith('?v=')&&!PINNED.has(url.href))
      await cache.delete(request);
  }
  await self.clients.claim();
})()));

async function remember(cache,key,response){
  if(response.ok&&response.type==='basic'){
    try{await cache.put(key,response.clone())}catch{} // Un cache plein ne doit pas bloquer la réponse.
  }
  return response;
}
async function respond(event){
  const request=event.request,url=new URL(request.url);
  const home=request.mode==='navigate'&&(url.pathname===ROOT.pathname||url.pathname===ROOT.pathname+'index.html');
  const key=home?ROOT.href:request;
  const cache=await caches.open(C).catch(()=>null);
  if(!cache)return fetch(request);
  const hit=await cache.match(key);
  if(hit&&PINNED.has(url.href))return hit;
  const network=fetch(request).then(response=>remember(cache,key,response));
  if(!hit)return network;
  event.waitUntil(network.catch(()=>{}));
  return Promise.race([
    network.then(response=>response.ok?response:hit,()=>hit),
    new Promise(resolve=>setTimeout(()=>resolve(hit),home?4000:6000))
  ]);
}
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method==='GET'&&request.url.startsWith(ROOT.href))event.respondWith(respond(event));
});
