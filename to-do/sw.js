const cacheName='andy-todo-05'
const shell=['./','index.html','cards.css','style.css','app.js','model.js','organize.js','config.js','sync.js','manifest.webmanifest','icon-192.png','icon-512.png']
const allowed=new Set(shell.map(s=>new URL(s,self.registration.scope).href))
self.addEventListener('message',e=>{if(e.data==='activate')e.waitUntil(self.skipWaiting())})
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(shell.map(s=>new Request(s,{cache:'reload'}))))))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const k of await caches.keys())if(k.startsWith('andy-todo-')&&k!==cacheName)await caches.delete(k)
  await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
  if(e.request.method==='GET'&&allowed.has(e.request.url))e.respondWith(caches.open(cacheName).then(async c=>(await c.match(e.request))||fetch(e.request)))
})
