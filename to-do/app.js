import {horizon,labels,date,iso,shift,monday,onDay,effective,legacy,candidates,checklist} from './model.js'
import {enabled,session,login,signup,logout,reconcile,rpc} from './sync.js'
const $=id=>document.getElementById(id)
const el=(tag,cls='',text='')=>Object.assign(document.createElement(tag),{className:cls,textContent:text})
function button(text,fn,cls='',title=''){
  return Object.assign(el('button',cls,text),{type:'button',onclick:fn,title})
}
function check(text,checked,fn){
  const input=Object.assign(el('input'),{type:'checkbox',checked,onchange:fn})
  input.setAttribute('aria-label',text)
  return input
}
const read=(key,fallback)=>JSON.parse(localStorage.getItem(key)||JSON.stringify(fallback))
const local=location.hostname==='127.0.0.1'||location.hostname==='localhost'
const account=session()?.id||'local'
const key='andy.todo.v1.'+account
const devices='andy.todo.v1.local'
let today=iso(new Date()),week=monday(today),month=today.slice(0,7)+'-01'
let queued=false
let incoming=[]
let records=read(key,null), filter='active', categories=new Set(), views=new Set(), editing, day, timer, busy=false
const tasks=()=>records.flatMap(r=>r.task?[r.task]:[])
const fmt=(s,opt={month:'short',day:'numeric'})=>date(s).toLocaleDateString('en-US',opt)
const open=t=>t.status!=='done'
const stamp=()=>new Date().toISOString()
function notice(msg=''){$('notice').hidden=!msg;$('notice').textContent=msg}
function toast(msg,undo){
  clearTimeout(timer)
  $('toast').hidden=false
  $('toast').textContent=msg
  if(undo)$('toast').append(button('Undo',()=>{$('toast').hidden=true;undo()}))
  timer=setTimeout(()=>$('toast').hidden=true,6000)
}
function write(next){
  if((session()?.id||'local')!==account){location.reload();throw Error('Account changed')}
  try{localStorage.setItem(key,JSON.stringify(next))}
  catch(e){alert('Storage full or unavailable. Export your list before continuing.');throw e}
  records=next
  render()
}
function mutate(id,task){
  const row=records.find(x=>x.id===id)
  if(row?.conflict){alert('Review the sync conflict in Settings first.');return}
  const next={id,version:row?.version||0,task,dirty:true}
  write(row?records.map(x=>x.id===id?next:x):[next,...records])
  setTimeout(sync,100)
}
async function sync(){
  if(busy){queued=true;return}
  if(session()?.id!==account||!navigator.onLine||document.hidden){status();return}
  busy=true;status()
  try{
    await navigator.locks.request(key,async()=>{
      if(session()?.id!==account)return
      records=read(key,[])
      await reconcile(()=>records,write)
    })
    const shared=await rpc('groups')
    if(JSON.stringify(shared)!==JSON.stringify(incoming)){incoming=shared;render()}
    notice()
  }catch(e){notice('Sync paused. Changes kept on this device. '+e.message)}
  finally{
    busy=false;status()
    if(queued){queued=false;setTimeout(sync,50)}
  }
}
function status(){
  $('state').textContent=!session()?'Sign in':!navigator.onLine?'Offline':records.some(r=>r.conflict)?'Review conflict':busy?'Syncing…':records.some(r=>r.dirty)?'Pending':$('notice').hidden?'Synced':'Paused'
}
function close(){for(const d of document.querySelectorAll('dialog[open]'))d.close();day=null}
function panel(title){
  close()
  $('panelTitle').textContent=title
  $('body').replaceChildren()
  $('panel').showModal()
  return $('body')
}
let linkDates=false
function showHorizon(){
  const plan=$('plan').value,due=$('due').value
  const range=horizon({plan,due})
  $('horizon').textContent=range ? range+' · '+(plan && due>plan?'Shown throughout this date range':'One scheduled day') : 'Unscheduled'
}
$('plan').oninput=()=>{if(linkDates)$('due').value=$('plan').value;showHorizon()}
$('due').oninput=()=>{linkDates=false;showHorizon()}
function edit(t,group=false,when=''){
  close()
  editing=t
  $('edit').reset()
  group=t?.group??group
  $('team').hidden=$('assign').hidden=!group
  $('heading').textContent=(t?'Edit':'New')+(group?' group task':' task')
  $('title').value=t?.title||''
  $('desc').value=t?.description||''
  $('label').value=t?.label||(categories.size===1?[...categories][0]:'General')
  $('star').checked=!!t?.star
  $('plan').value=t?.plan??(t?'':when||today)
  linkDates=!t
  $('due').value=t?t.due||'':$('plan').value
  showHorizon()
  $('people').value=t?.people||''
  $('shareLine').hidden=!session()
  $('share').checked=!!t?.sharedWith?.length
  $('scope').textContent=session()?'Members see title, notes, dates and the whole checklist, including assignees. No mail is sent.':'Sign in to share. Device-only groups are private.'
  $('contacts').replaceChildren(...[...new Set(tasks().flatMap(x=>x.people?.split(',').map(a=>a.trim())||[]).filter(Boolean))].map(x=>new Option(x,x)))
  $('steps').value=t?.steps.map(s=>s.text).join('\n')||''
  $('more').open=!!$('steps').value
  $('remove').hidden=!t
  $('editor').showModal()
  $('title').focus()
}
$('edit').onsubmit=e=>{
  e.preventDefault()
  if(!$('title').value.trim())return $('title').focus()
  const current=tasks().find(t=>t.id===editing?.id)
  if(editing&&JSON.stringify(current)!==JSON.stringify(editing)){alert('This task changed while open. Reopen it before saving.');return}
  const t={...editing||{id:crypto.randomUUID(),createdAt:stamp(),status:'open',source:'manual'},title:$('title').value.trim(),
    description:$('desc').value.trim(),label:$('label').value,star:$('star').checked,plan:$('plan').value,due:$('due').value,
    group:!$('team').hidden,people:$('people').value.trim(),steps:checklist($('steps').value,editing?.steps)}
  t.sharedWith=[]
  if(t.group && $('share').checked && session()){
    t.sharedWith=t.people.split(',').map(s=>s.trim().toLowerCase()).filter(s=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))
    if(!t.sharedWith.length)return alert('Enter at least one co-author email.')
    if(t.sharedWith.some(s=>!editing?.sharedWith?.includes(s))&&!confirm('Share this task, including the full checklist, with '+t.sharedWith.join(', ')+' when synced?'))return
  }
  mutate(t.id,t)
  close()
  toast(editing?'Task saved':'Task added')
}
$('remove').onclick=()=>{
  const t=editing
  if(!confirm('Delete “'+t.title+'”?'))return
  if(JSON.stringify(tasks().find(x=>x.id===t.id))!==JSON.stringify(t))return alert('Task changed. Reopen before deleting.')
  mutate(t.id,null);close();toast('Task deleted',()=>mutate(t.id,t))
}
function celebrate(){
  if(read('quiet',false)||matchMedia('(prefers-reduced-motion: reduce)').matches)return
  const themes=['flag','cal','barca','🤖','💻','💡','🔬','icon']
  const theme=themes[Math.floor(Math.random()*themes.length)]
  for(let i=0;i<18;i++){
    const s=el('span','spark')
    const symbol=i%3===2?themes[Math.floor(Math.random()*themes.length)]:theme
    if(['flag','cal','barca','icon'].includes(symbol)){
      s.append(el('span','emblem '+symbol,symbol==='cal'?'Cal':symbol==='barca'?'FCB':''))
    }else s.textContent=symbol
    s.setAttribute('aria-hidden','true')
    s.style.setProperty('--x',Math.cos(i*2.4)*(12+Math.random()*28)+'vw')
    s.style.setProperty('--y',Math.sin(i*2.4)*(12+Math.random()*27)-9+'vh')
    document.body.append(s);setTimeout(()=>s.remove(),1150)
  }
}
function toggle(t){
  const done=open(t)
  mutate(t.id,{...t,status:done?'done':'open',completedAt:done?stamp():null,finishedDay:done?today:''})
  if(done)celebrate()
  toast(done?'Task completed':'Task reopened',()=>mutate(t.id,t))
}
function card(t){
  const node=el('article','task-card'+(open(t)?'':' done'))
  node.style.setProperty('--accent',labels[t.label])
  const tick=check('Complete '+t.title,!open(t),()=>toggle(t))
  tick.className='task-check'
  const body=el('div','task-body')
  body.append(button(t.title,()=>edit(t),'task-title'))
  if(t.description)body.append(el('p','task-desc',t.description))
  const meta=el('div','task-meta')
  meta.append(el('span','task-label-chip',t.label))
  if(t.group)meta.append(el('span','task-source',t.people||'Group task'))
  const d=effective(t,today)
  meta.append(el('span','task-date',d?(d===today?'Today':fmt(d))+(t.plan!==d?' · from '+fmt(t.plan):''):'Unscheduled'))
  if(horizon(t))meta.append(el('span','period',horizon(t)))
  if(t.due&& (t.due!==d||t.due<today))meta.append(el('span','task-date'+(t.due<today&&open(t)?' overdue':''),'Due '+fmt(t.due)))
  if(t.createdAt)meta.append(el('span','task-source','Added '+String(t.createdAt).slice(0,10)))
  body.append(meta)
  if(t.steps.length){
    const details=el('details','steps')
    details.append(el('summary','',t.steps.filter(s=>s.done).length+' / '+t.steps.length+' subtasks'))
    t.steps.forEach((s,i)=>{
      const label=el('label')
      label.append(check(s.text,s.done,()=>mutate(t.id,{...t,steps:t.steps.map((x,j)=>i===j?{...x,done:!x.done}:x)})),s.text)
      details.append(label)
    })
    body.append(details)
  }
  if(t.sharedWith?.length && session()){
    body.append(button('Preview invitation',()=>{
      const b=panel('Invitation preview')
      const link='https://aodavilaospina.github.io/to-do/#group='+encodeURIComponent(t.id)
      const msg='Let’s work on “'+t.title+'”. Sign in with your invited email to open the shared checklist.\n\n'+link
      b.append(el('p','',msg))
      for(const email of t.sharedWith){
        const a=el('a','', 'Draft email to '+email)
        a.href='mailto:'+encodeURIComponent(email)+'?subject='+encodeURIComponent(t.title)+'&body='+encodeURIComponent(msg)
        b.append(a,el('br'))
      }
    },'muted'))
  }
  const star=button(t.star?'★':'☆',()=>mutate(t.id,{...t,star:!t.star}),'priority','Next Up')
  star.setAttribute('aria-pressed',!!t.star)
  star.setAttribute('aria-label','Prioritize '+t.title)
  node.append(tick,body,star)
  node.dataset.id=t.id
  return node
}
function list(rows,msg='No matching tasks.'){
  const block=el('div','task-list')
  block.append(...(rows.length?rows.map(card):[el('p','empty-state',msg)]))
  return block
}
const sections=['Today','Week','All Tasks','Group Tasks','Month']
function section(name,caption){
  const sec=el('section'),line=el('div','line')
  line.append(el('h2','',name),typeof caption==='string'?el('span','caption',caption):caption)
  sec.append(line)
  if(!views.size||views.has(name))$('content').append(sec)
  return sec
}
function arrows(title,move,period){
  const line=el('div','actions')
  line.append(button('‹',()=>move(-1),'','Previous '+period),button(title,()=>move(0),'','Current '+period),button('›',()=>move(1),'','Next '+period))
  return line
}
function dot(t){
  const d=el('span','dot')
  d.style.setProperty('--accent',labels[t.label])
  return d
}
function showDay(s,rows){
  const body=panel(fmt(s,{weekday:'long',month:'short',day:'numeric',year:'numeric'}))
  day=s
  body.append(button('＋ Task',()=>edit(null,false,s)),button('＋ Group',()=>edit(null,true,s)),list(rows.filter(t=>onDay(t,s,today))))
}
function render(){
  const expanded=[...document.querySelectorAll('article details[open]')].map(x=>x.closest('article').dataset.id)
  status()
  const q=$('searchBox').value.trim().toLowerCase()
  const all=tasks().filter(t=>(!categories.size||categories.has(t.label))&&[t.title,t.description,t.label,t.people,...t.steps.map(s=>s.text)].join(' ').toLowerCase().includes(q))
  const rows=all.filter(t=>filter==='all'||open(t)===(filter==='active'))
  $('content').replaceChildren()
  for(const b of $('views').children)b.setAttribute('aria-pressed',views.has(b.textContent))
  for(const b of $('labels').children){b.classList.toggle('active',categories.has(b.textContent));b.setAttribute('aria-pressed',categories.has(b.textContent))}
  for(const b of $('filters').children){b.classList.toggle('active',filter===b.textContent.toLowerCase());b.setAttribute('aria-pressed',b.classList.contains('active'))}
  if(!tasks().length&&!session()&&!incoming.length){
    const prompt=el('p','muted','This list is saved on this device. ')
    prompt.append(button('Sign in or import tasks',settings))
    $('content').append(prompt)
  }
  const daily=section('Today',fmt(today,{weekday:'long',month:'long',day:'numeric'}))
  const stars=rows.filter(t=>t.star&&open(t))
  if(stars.length)daily.append(el('h3','','★ Next Up'),list(stars),el('h3','','On the schedule'))
  daily.append(list(rows.filter(t=>onDay(t,today,today)&&!stars.includes(t)),stars.length?'No other tasks scheduled for today.':'No tasks scheduled for today.'))
  if(!stars.length&&!rows.some(t=>onDay(t,today,today))&&rows.some(t=>open(t)&&!t.plan)){
    const choose=button('Choose from unscheduled tasks',()=>{
      const body=panel('Plan for today')
      for(const t of rows.filter(t=>open(t)&&!t.plan))body.append(button(t.title,()=>{mutate(t.id,{...t,plan:today});close()}))
    })
    daily.querySelector('.empty-state').append(el('br'),choose)
  }
  const weekly=section('Week',arrows(fmt(week)+' – '+fmt(shift(week,6)),n=>{week=n?shift(week,n*7):monday(today);render()},'week'))
  const strip=el('div','week')
  for(let i=0;i<7;i++){
    const s=shift(week,i),cell=el('div',s===today?'today':'')
    cell.append(button(fmt(s,{weekday:'short',day:'numeric'}),()=>showDay(s,rows),'weekday'))
    const matches=rows.filter(t=>onDay(t,s,today))
    for(const t of matches){
      const item=button('',()=>edit(t),open(t)?'':'strike')
      item.append(dot(t),t.title)
      cell.append(item)
    }
    if(!matches.length)cell.append(el('span','muted','—'))
    strip.append(cell)
  }
  weekly.append(strip)
  const total=all.length,done=all.filter(t=>!open(t)).sort((a,b)=>String(b.completedAt).localeCompare(String(a.completedAt)))
  const rate=total?Math.round(done.length/total*100):0
  const overall=section('All Tasks',rows.length+' shown')
  overall.append(list(rows))
  const tracker=el('div','tracker')
  for(const [k,v] of Object.entries({Total:total,Open:total-done.length,Done:done.length,Completion:rate+'%'})){
    const item=el('div','tracker-card')
    item.append(el('span','tracker-number',v),el('span','tracker-caption',k))
    tracker.append(item)
  }
  overall.append(tracker)
  if(done.length){
    const recent=el('ul','achievements-list')
    for(const t of done.slice(0,5)){
      const item=el('li','',t.title)
      item.append(el('span','ach-date',t.completedAt?.slice(0,10)||''))
      recent.append(item)
    }
    overall.append(el('h3','','Recently Completed'),recent)
  }
  const groups=rows.filter(t=>t.group)
  const invited=incoming.filter(r=>!categories.size&&[r.title,r.notes].join(' ').toLowerCase().includes(q)&&(filter==='all'||r.finished===(filter==='done')))
  const groupSection=section('Group Tasks',(groups.length+invited.length)+' shown')
  if(groups.length||!invited.length)groupSection.append(list(groups,'No group tasks in this view.'))
  for(const row of invited.filter(r=>Array.isArray(r.steps)&&r.steps.every(s=>typeof s?.text==='string'))){
    const box=el('article','task-card')
    const body=el('div','task-body')
    body.append(el('span','muted','Shared with me'),el('div','task-title',row.title),el('p','task-desc',row.notes||''),el('span','muted',[row.planned,row.deadline&&'Due '+row.deadline].filter(Boolean).join(' · ')))
    for(const [i,step] of row.steps.entries()){
      const label=el('label')
      const input=check(step.text,step.done,async()=>{
        input.disabled=true
        try{
          if(!await rpc('progress',{person:row.owner,item_id:row.item,rev:row.rev,step_no:i,completed:input.checked}))throw Error()
          await sync()
        }catch{input.checked=step.done;input.disabled=false;toast('Could not update. Check your connection or refresh.')}
      })
      input.disabled=row.finished||step.text.split('|')[1]?.trim().toLowerCase()!==session()?.email.toLowerCase()
      label.append(input,step.text);body.append(label,el('br'))
    }
    box.append(body);groupSection.append(box)
    if(location.hash==='#group='+encodeURIComponent(row.item)){box.scrollIntoView();history.replaceState(null,'',location.pathname)}
  }
  const monthly=section('Month',arrows(fmt(month,{month:'long',year:'numeric'}),n=>{
    const d=date(month)
    d.setMonth(d.getMonth()+n)
    month=n?iso(d):today.slice(0,7)+'-01';render()
  },'month'))
  const grid=el('div','calendar')
  for(const title of ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'])grid.append(el('span','',title))
  for(let s=monday(month);s<month;s=shift(s,1))grid.append(el('span'))
  for(let s=month;s.slice(0,7)===month.slice(0,7);s=shift(s,1)){
    const matches=rows.filter(t=>onDay(t,s,today)),cell=button(String(date(s).getDate()),()=>showDay(s,rows),s===today?'today':'')
    cell.setAttribute('aria-label',fmt(s)+', '+matches.length+' tasks')
    const dots=el('span','dots')
    dots.append(...matches.map(dot));cell.append(dots);grid.append(cell)
  }
  monthly.append(grid)
  if(day&&$('panel').open)showDay(day,rows)
  for(const d of document.querySelectorAll('article details'))if(expanded.includes(d.closest('article').dataset.id))d.open=true
}
function preview(data){
  const choices=candidates(records,data).map(t=>({...t,sharedWith:[]}))
  const body=panel('Review import')
  body.append(el('p','muted',choices.length+' new · '+(data.length-choices.length)+' existing IDs skipped. Nothing will overwrite an existing task.'))
  if(!choices.length)return
  const selected=new Set(choices)
  const accept=button('Import selected',()=>{
    const add=candidates(records,[...selected])
    write([...add.map(task=>({task,id:task.id,version:0,dirty:true})),...records])
    close();toast(add.length+' tasks imported');sync()
  },'primary')
  for(const t of choices){
    const label=el('label')
    label.append(check(t.title,true,e=>e.target.checked?selected.add(t):selected.delete(t.id)),t.title)
    if(t.description)label.append(el('div','muted',t.description))
    body.append(label)
  }
  body.append(accept)
}
function settings(){
  const body=panel('Settings & backups')
  const quiet=el('label')
  quiet.append(check('Celebrations',!read('quiet',false),e=>localStorage.setItem('quiet',JSON.stringify(!e.target.checked))),'Celebrate completed tasks')
  body.append(quiet,button('Install To-Do',installHelp),el('h3','','Task data'),el('p','muted','Export a private copy before clearing browser storage. Imports add missing tasks only.'))
  const file=Object.assign(el('input'),{type:'file',accept:'.json',hidden:true})
  file.onchange=async()=>{try{preview(JSON.parse(await file.files[0].text()))}catch{alert('Could not read this task backup.')}}
  body.append(button('Export JSON',()=>{
    const a=el('a')
    a.download='andy-todo-'+today+'.json'
    a.href=URL.createObjectURL(new Blob([JSON.stringify(tasks(),null,2)],{type:'application/json'}))
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
  }),button('Import JSON',()=>file.click()),file)
  if(local)body.append(button('Review whiteboards',async()=>preview(await (await fetch('./whiteboards.json')).json())))
  body.append(el('h3','','Private sync'))
  if(session()){
    body.append(el('p','muted',session().email+' · Local copies stay on this device after signing out.'))
    if(read(devices,[]).length)body.append(button('Review device tasks',()=>preview(read(devices,[]).flatMap(r=>r.task?[r.task]:[]))))
    body.append(button('Sign out',()=>{logout();location.reload()}))
    for(const r of records.filter(r=>r.conflict)){
      const saved=r.conflict.task
      const detail=el('details')
      detail.append(el('summary','','Review conflict · '+(r.task||saved).title),el('pre','',JSON.stringify({local:r.task,remote:saved},null,2)))
      const resolve=keep=>{
        if(records.find(x=>x.id===r.id)?.conflict?.version!==r.conflict.version)return settings()
        const next={id:r.id,task:keep?r.task:saved,dirty:keep,version:r.conflict.version}
        write(records.map(x=>x.id===r.id?next:x));settings();sync()
      }
      detail.append(button('Keep local',()=>resolve(true)),button('Keep cloud',()=>resolve(false)))
      body.append(detail)
    }
  }else if(enabled){
    body.append(el('p','muted','Sign in on a trusted device. Your private account opens separately. Use Review device tasks to bring local work into it.'))
    const form=el('form'),email=Object.assign(el('input'),{type:'email',required:true,placeholder:'Email',autocomplete:'email'})
    const pass=Object.assign(el('input'),{type:'password',required:true,placeholder:'Password',autocomplete:'current-password'})
    const msg=el('p','muted')
    form.append(email,pass,Object.assign(el('button','primary','Sign in'),{type:'submit'}),msg)
    form.onsubmit=async e=>{
      e.preventDefault()
      try{await login(email.value.trim(),pass.value);location.reload()}
      catch{msg.textContent='Sign-in failed. Check your connection, email and password.'}
    }
    form.append(button('Create account',async()=>{
      if(!form.reportValidity())return
      if(pass.value.length<10){msg.textContent='Choose at least 10 characters.';return}
      try{
        await signup(email.value.trim(),pass.value)
        msg.textContent='Check your email for a confirmation link. After confirming, return here and sign in.'
      }catch{msg.textContent='Could not register. Check your email and password or try again later.'}
    }))
    body.append(form)
  }
}
for(const name of sections)$('views').append(button(name,()=>{
  if(views.has(name))views.delete(name);else views.add(name)
  if(views.size===sections.length)views.clear()
  render()
}))
for(const [name,color] of Object.entries(labels)){
  const b=button(name,()=>{if(categories.has(name))categories.delete(name);else categories.add(name);if(categories.size===Object.keys(labels).length)categories.clear();render()},'label-chip')
  if(name==='Learning')b.title='Lectures, seminars, paper reading and conferences'
  b.style.setProperty('--accent',color)
  $('labels').append(b)
  $('label').add(new Option(name,name))
}
for(const name of ['Active','All','Done'])$('filters').append(button(name,()=>{filter=name.toLowerCase();render()}))
let installPrompt
window.addEventListener('beforeinstallprompt',e=>{
  e.preventDefault()
  installPrompt=e
  $('install').hidden=false
})
window.addEventListener('appinstalled',()=>{$('install').hidden=true;installPrompt=null})
async function installHelp(){
  if(matchMedia('(display-mode: standalone)').matches||navigator.standalone)return toast('To-Do is already open as an app.')
  if(installPrompt){
    const p=installPrompt
    installPrompt=null
    await p.prompt()
    $('install').hidden=true
    return
  }
  const b=panel('Install To-Do')
  b.append(el('h3','','iPhone and iPad'),el('p','','In Safari, tap Share → Add to Home Screen. Turn on Open as Web App if shown, then tap Add.'),
    el('h3','','Computer'),el('p','','In Chrome, use the install icon in the address bar or the menu → Cast, save, and share → Install page as app.'),
    el('p','muted','Open the icon and sign in with the same email on each device. Make sure the status says Synced before switching devices.'))
}
$('install').onclick=installHelp
if(/iPad|iPhone/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)$('install').hidden=!!navigator.standalone
$('searchBox').oninput=render
$('individual').onclick=()=>edit()
$('group').onclick=()=>edit(null,true)
$('prefs').onclick=$('settings').onclick=settings
for(const b of document.querySelectorAll('[data-close]'))b.onclick=close
function tick(){
  const next=iso(new Date())
  if(next!==today){
    if(week===monday(today))week=monday(next)
    if(month.startsWith(today.slice(0,7)))month=next.slice(0,7)+'-01'
    today=next;render()
  }
}
function midnight(){
  const next=new Date()
  next.setHours(24,0,0,100)
  setTimeout(()=>{tick();midnight()},Math.max(100,next-Date.now()))
}
if(!records){
  let base=read('todoDashboard_base_v2',[])
  if(!session()&&local&&!base.length){
    try{base=await (await fetch('./baseline.json')).json()}catch{}
  }
  const initial=session()?[]:legacy(base,read('todoDashboard_overrides_v2',{}))
  write(initial.map(task=>({id:task.id,task,dirty:true,version:0})))
}
window.addEventListener('storage',e=>{if(e.key==='andy.session'&&(session()?.id||'local')!==account)location.reload();if(e.key===key){records=read(key,[]);render()}})
window.addEventListener('online',sync)
window.addEventListener('offline',status)
document.addEventListener('visibilitychange',()=>{tick();sync()})
if(location.hash.startsWith('#group=')){views.add('Group Tasks');filter='all';if(!session())settings()}
render();midnight();sync()
setInterval(sync,20000)
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>notice('Offline app unavailable on this device.'))
