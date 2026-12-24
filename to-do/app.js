import {clean,fold,validOption,optionId,catalog,values,suggestions,matches,ink} from './organize.js'
import {horizon,date,iso,shift,monday,onDay,effective,legacy,candidates,checklist,progress,completionDay} from './model.js'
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
const periodKey=key+'.progress'
const periods={quarter:'This quarter',rolling:'Last 3 months',all:'All time'}
let period=read(periodKey,'quarter')
if(!Object.hasOwn(periods,period))period='quarter'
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
      options=read(optionKey,[])
      await reconcile(()=>records,write)
      if(session()?.id===account)await reconcile(()=>options,saveOptions,true)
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
  $('state').textContent=!session()?'Sign in':!navigator.onLine?'Offline':[...records,...options].some(r=>r.conflict)?'Review conflict':busy?'Syncing…':[...records,...options].some(r=>r.dirty)?'Pending':$('notice').hidden?'Synced':'Paused'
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
  markerInputs(t)
  $('label').value=t?tag(t):(categories.size===1?[...categories][0]:'General')
  $('star').checked=!!t?.star
  $('plan').value=t?.plan??(t?'':when||today)
  linkDates=!t
  $('due').value=t?t.due||'':$('plan').value
  showHorizon()
  $('emails').value=t?.sharedWith?.join(', ')||''
  $('shareLine').hidden=!session()
  $('share').checked=!!t?.sharedWith?.length
  $('scope').textContent=session()?'Members see title, notes, dates and the whole checklist, including assignees. No mail is sent.':'Sign in to share. Device-only groups are private.'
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
    ...markerData(),group:!$('team').hidden,people:clean($('people').value),steps:checklist($('steps').value,editing?.steps)}
  t.sharedWith=[]
  if(t.group && $('share').checked && session()){
    t.sharedWith=$('emails').value.split(',').map(s=>s.trim().toLowerCase()).filter(s=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))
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
  const racing=['ferrari','f1','🏎️','🏁','🏆']
  const raceDay=Math.random()<0.25
  const pool=raceDay?racing:themes
  const theme=pool[Math.floor(Math.random()*pool.length)]
  for(let i=0;i<18;i++){
    const s=el('span','spark')
    const symbol=raceDay?racing[(i+racing.indexOf(theme))%racing.length]:i%3===2?pool[Math.floor(Math.random()*pool.length)]:theme
    if(symbol==='ferrari'||symbol==='f1'){
        s.append(el('span','emblem '+symbol,symbol==='f1'?'F1':'♞'))
      }else if(['flag','cal','barca','icon'].includes(symbol)){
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
  node.style.setProperty('--accent',colors.get(tag(t)))
  const tick=check('Complete '+t.title,!open(t),()=>toggle(t))
  tick.className='task-check'
  const body=el('div','task-body')
  body.append(button(t.title,()=>edit(t),'task-title'))
  if(t.description)body.append(el('p','task-desc',t.description))
  const meta=el('div','task-meta')
  const chip=el('span','task-label-chip',tag(t))
  chip.style.color=ink(colors.get(tag(t)))
  meta.append(chip)
  markerChips(t,meta)
  if(t.group&&!t.people)meta.append(el('span','task-source','Group task'))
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
  d.style.setProperty('--accent',colors.get(tag(t)))
  return d
}
function showDay(s,rows){
  const body=panel(fmt(s,{weekday:'long',month:'short',day:'numeric',year:'numeric'}))
  day=s
  body.append(button('＋ Task',()=>edit(null,false,s)),button('＋ Group',()=>edit(null,true,s)),list(rows.filter(t=>onDay(t,s,today))))
}
function render(){
  organize()
  const expanded=[...document.querySelectorAll('article details[open]')].map(x=>x.closest('article').dataset.id)
  status()
  const q=$('searchBox').value.trim().toLowerCase()
  const all=tasks().filter(t=>(!categories.size||categories.has(tag(t)))&&matches(t,picks)&&[t.title,t.description,tag(t),...fields.flatMap(f=>values(t,f.id)),...t.steps.map(s=>s.text)].join(' ').toLowerCase().includes(q))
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
  const {total,done,open:remaining,rate,start}=progress(all,today,period)
  const overall=section('All Tasks',rows.length+' shown')
  overall.append(list(rows))
  const range=el('div','progress-range')
  const picker=el('select')
  picker.id='progressPeriod'
  picker.setAttribute('aria-label','Progress period')
  for(const [value,label] of Object.entries(periods))picker.add(new Option(label,value))
  picker.value=period
  picker.onchange=()=>{
    period=picker.value
    localStorage.setItem(periodKey,JSON.stringify(period))
    render()
    $('progressPeriod')?.focus({preventScroll:true})
  }
  const dates={month:'short',day:'numeric',year:'numeric'}
  const span=start?fmt(start,dates)+' – '+fmt(today,dates):'Full history'
  range.append(el('h3','','Progress'),picker,el('span','muted',span))
  overall.append(range)
  const tracker=el('div','tracker')
  for(const [k,v] of Object.entries({Total:total,Open:remaining,Done:done.length,Completion:rate+'%'})){
    const item=el('div','tracker-card')
    item.append(el('span','tracker-number',v),el('span','tracker-caption',k))
    tracker.append(item)
  }
  overall.append(tracker,el('p','muted progress-note',start?'Includes all open tasks and tasks completed in this period. Older completions stay in Done.':'Includes all open and completed tasks.'))
  if(done.length){
    const recent=el('ul','achievements-list')
    for(const t of done.slice(0,5)){
      const item=el('li','',t.title)
      item.append(el('span','ach-date',completionDay(t)))
      recent.append(item)
    }
    overall.append(el('h3','','Recently Completed'),recent)
  }
  const groups=rows.filter(t=>t.group)
  const invited=incoming.filter(r=>!categories.size&&!picks.size&&[r.title,r.notes].join(' ').toLowerCase().includes(q)&&(filter==='all'||r.finished===(filter==='done')))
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
function preview(backup){
  const data=Array.isArray(backup)?backup:backup.tasks
  const extra=Array.isArray(backup.options)?backup.options.filter(o=>validOption(o)&&!options.some(x=>x.id===o.id)):[]
  const choices=candidates(records,data).map(t=>({...t,sharedWith:[]}))
  const body=panel('Review import')
  body.append(el('p','muted',choices.length+' new · '+(data.length-choices.length)+' existing IDs skipped. Nothing will overwrite an existing task.'))
  if(extra.length)body.append(el('p','muted',extra.length+' new label or dropdown settings will also be imported.'))
  if(!choices.length&&!extra.length)return
  const selected=new Set(choices)
  const accept=button('Import selected',()=>{
    const add=candidates(records,[...selected])
    const incoming=new Map(extra.filter(o=>!options.some(x=>x.id===o.id)).map(task=>[task.id,{id:task.id,task,dirty:true,version:0}]))
    if(incoming.size)saveOptions([...options,...incoming.values()])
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
async function widgets(){
  const body=panel('iPhone & iPad widgets')
  const file='https://aodavilaospina.github.io/to-do/To-Do.scripting'
  const link=(title,href)=>Object.assign(el('a','',title),{href,target:'_blank',rel:'noopener noreferrer'})
  body.append(el('p','','Add all four widgets using Scripting on each device. Your pairing code works once for ten minutes.'))
  const steps=el('p')
  steps.append(link('1. Get Scripting','https://apps.apple.com/us/app/id6479691128'),' · ',
    link('2. Import To-Do','https://scripting.fun/import_scripts?urls='+encodeURIComponent(JSON.stringify([file]))),
    ' · ',link('Download file',file))
  body.append(steps,el('p','muted','3. Copy a code below, then run To-Do in Scripting and paste it. The script can read your first six tasks, including Project and Team, see counts and complete tasks. Only pair trusted devices.'))
  body.append(el('p','muted','Add a Scripting widget and choose To-Do. Small shows Focus. Set a second small widget’s Parameter to private for counts only. Medium shows Short list and large shows Agenda. Tap a colored circle to finish a task.'))
  if(!session()){body.append(button('Sign in first',settings));return}
  const area=el('section')
  body.append(area)
  const current=()=>area.isConnected&&$('panel').open&&session()?.id===account
  async function manage(action,device){
    if(!current())return
    area.replaceChildren(el('p','muted','Connecting…'))
    try{
      const result=await rpc('widgets',{action,device_name:device||null})
      if(!current())return
      area.replaceChildren()
      if(action==='issue'){
        const code=Object.assign(el('input'),{readOnly:true,value:result.code,autocomplete:'off'})
        code.setAttribute('aria-label','One-time code')
        code.onclick=()=>code.select()
        const clear=()=>{code.value=''}
        $('panel').addEventListener('close',clear,{once:true})
        setTimeout(clear,600000)
        const copy=button('Copy code',async()=>{
          try{await navigator.clipboard.writeText(code.value);copy.textContent='Copied ✓'}
          catch{code.select();copy.textContent='Select and copy'}
        },'primary')
        area.append(el('h3','',device+' · One-time code'),code,copy,button('Back to devices',()=>{clear();manage('list')}))
        return
      }
      for(const name of ['iPhone','iPad']){
        const item=result.find(x=>x.device===name)
        area.append(el('h3','',name+' · '+(!item?'Not paired':item.paired?'Paired':'Code issued')))
        area.append(button(item?'Replace code':'Create code',()=>{
          if(!item||confirm('Disconnect the current '+name+' pairing and create a new code?'))manage('issue',name)
        },'primary'))
        if(item)area.append(button('Revoke',()=>{if(confirm('Revoke widget access for this '+name+'?'))manage('revoke',name)}))
      }
      area.append(el('p','muted','Pairings last one year and stay active after website sign-out. Revoke here to disconnect. Remove the widget to clear any visible copy.'))
    }catch{if(current())area.replaceChildren(el('p','','Could not reach your account. Check your connection and sign-in.'),button('Retry',()=>manage('list')))}
  }
  await manage('list')
}
function settings(){
  const body=panel('Settings & backups')
  const quiet=el('label')
  quiet.append(check('Celebrations',!read('quiet',false),e=>localStorage.setItem('quiet',JSON.stringify(!e.target.checked))),'Celebrate completed tasks')
  body.append(quiet,button('Install To-Do',installHelp),button('iPhone & iPad widgets',widgets))
  if(/Windows/i.test(navigator.userAgent)){
    const startup=el('details','startup')
    startup.append(el('summary','','Open at Windows sign-in'),
      el('p','muted','In the Chrome profile where you installed the app, open chrome://apps. Right-click Andy · To-Do and check or uncheck Launch at startup. This setting applies only to this PC.'))
    const copy=button('Copy chrome://apps',async()=>{
      try{await navigator.clipboard.writeText('chrome://apps');copy.textContent='Copied ✓'}
      catch{copy.textContent='Type chrome://apps in Chrome'}
    })
    startup.append(copy)
    body.append(startup)
  }
  body.append(el('h3','','Task data'),el('p','muted','Export a private copy before clearing browser storage. Imports add missing tasks only.'))
  const file=Object.assign(el('input'),{type:'file',accept:'.json',hidden:true})
  file.onchange=async()=>{try{preview(JSON.parse(await file.files[0].text()))}catch{alert('Could not read this task backup.')}}
  body.append(button('Export JSON',()=>{
    const a=el('a')
    a.download='andy-todo-'+today+'.json'
    a.href=URL.createObjectURL(new Blob([JSON.stringify({tasks:tasks(),options:options.map(r=>r.task)},null,2)],{type:'application/json'}))
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
  }),button('Import JSON',()=>file.click()),file)
  if(local)body.append(button('Review whiteboards',async()=>preview(await (await fetch('./whiteboards.json')).json())))
  body.append(el('h3','','Private sync'))
  if(session()){
    body.append(el('p','muted',session().email+' · Local copies stay on this device after signing out.'))
    if(read(devices,[]).length)body.append(button('Review device tasks',()=>preview(read(devices,[]).flatMap(r=>r.task?[r.task]:[]))))
    body.append(button('Sign out',()=>{logout();location.reload()}))
    for(const r of [...records,...options].filter(r=>r.conflict)){
      const setting=options.includes(r)
      const saved=r.conflict.task
      const detail=el('details')
      detail.append(el('summary','','Review conflict · '+(r.task||saved).title),el('pre','',JSON.stringify({local:r.task,remote:saved},null,2)))
      const resolve=keep=>{
        const current=setting?options:records
        if(current.find(x=>x.id===r.id)?.conflict?.version!==r.conflict.version)return settings()
        const next={id:r.id,task:keep?r.task:saved,dirty:keep,version:r.conflict.version}
        const save=setting?saveOptions:write
        save(current.map(x=>x.id===r.id?next:x));settings();sync()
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
const optionKey='andy.options.v1.'+account
let options=read(optionKey,[]), colors, fields
const picks=new Map()
const tag=t=>colors.has(t.label)?t.label:'General'
function saveOptions(next){
  if((session()?.id||'local')!==account)throw Error('Account changed')
  localStorage.setItem(optionKey,JSON.stringify(next))
  options=next
  render()
}
function setOption(kind,title,color,removed=false){
  const id=optionId(kind,title),old=options.find(r=>r.id===id)
  if(old?.conflict)return alert('Resolve the conflict in Settings first.')
  const row={id,task:{id,title,kind,color,removed},dirty:true,version:old?.version||0}
  if(!validOption(row.task))return alert('Choose another name.')
  saveOptions([...options.filter(r=>r.id!==id),row])
  setTimeout(sync,100)
  manage()
}
function manage(){
  const body=panel('Labels & dropdowns')
  const form=el('form','customize')
  const kind=el('select')
  kind.setAttribute('aria-label','Type')
  kind.add(new Option('Label','label'))
  kind.add(new Option('Dropdown','field'))
  const name=Object.assign(el('input'),{required:true,maxLength:40,placeholder:'New label',id:'optionName'})
  const color=Object.assign(el('input'),{type:'color',value:'#317974',title:'Label color',id:'optionColor'})
  kind.onchange=()=>{
    color.hidden=kind.value==='field'
    name.placeholder=color.hidden?'e.g. Stage':'New label'
  }
  const msg=el('div','overdue')
  form.append(kind,name,color,el('button','primary','Add'))
  form.onsubmit=e=>{
    e.preventDefault()
    const title=clean(name.value)
    if(!title||[...colors.keys(),...fields.map(f=>f.title)].some(x=>fold(x)===fold(title))){
      msg.textContent='Choose a unique name.';return
    }
    const previous=options.find(o=>o.id===optionId(kind.value,title))?.task
    setOption(kind.value,previous?.title||title,color.value)
  }
  body.append(form,msg,el('h3','','Labels'))
  for(const [title,hex] of colors){
    const row=el('div','optionRow')
    const chip=el('span','task-label-chip',title)
    chip.style.setProperty('--accent',hex)
    chip.style.color=ink(hex)
    row.append(chip)
    if(title!=='General')row.append(button('Delete',()=>{
      const count=tasks().filter(t=>t.label===title).length
      if(confirm('Remove '+title+'? '+count+' tasks will appear under General. Adding this label again restores the grouping for unchanged tasks.'))setOption('label',title,hex,true)
    },'muted','Delete '+title))
    else row.append(el('small','','Default'))
    body.append(row)
  }
  body.append(el('h3','','Dropdowns'),el('small','','Project and Team are always available. Add a field here, then enter its values in your tasks.'))
  for(const f of fields.slice(2)){
    const row=el('div','optionRow',f.title)
    row.append(button('Remove',()=>{
      if(confirm('Hide '+f.title+'? Add the same dropdown again to recover its values.'))setOption('field',f.title,'',true)
    },'muted'))
    body.append(row)
  }
}
$('manage').onclick=manage
function organize(){
  const data=tasks()
  ;({colors,fields}=catalog(options,data))
  for(const c of categories)if(!colors.has(c))categories.delete(c)
  for(const id of picks.keys())if(!fields.some(f=>f.id===id))picks.delete(id)
  const chips=[]
  for(const [name,color] of colors){
    const b=button(name,()=>{
      if(categories.has(name))categories.delete(name);else categories.add(name)
      if(categories.size===colors.size)categories.clear()
      render()
    },'label-chip')
    if(name==='Learning')b.title='Lectures, seminars, paper reading and conferences'
    b.style.setProperty('--accent',color)
    if(categories.has(name))b.style.color=ink(color)
    chips.push(b)
  }
  $('labels').replaceChildren(...chips)
  $('markers').replaceChildren(...fields.map(f=>{
    const control=el('select')
    control.setAttribute('aria-label','Filter by '+f.title)
    control.dataset.field=f.id
    control.add(new Option(f.title,''))
    const choices=suggestions(data,f.id)
    for(const s of choices)control.add(new Option(s,s))
    if(picks.has(f.id)){
      const selected=choices.find(s=>fold(s)===fold(picks.get(f.id)))
      if(selected){control.value=selected;control.className='picked'}
      else picks.delete(f.id)
    }
    control.onchange=()=>{
      if(control.value)picks.set(f.id,control.value);else picks.delete(f.id)
      render()
    }
    return control
  }))
  if(picks.size)$('markers').append(button('Clear',()=>{picks.clear();render()},'muted','Clear dropdown filters'))
}
function markerInputs(t){
  $('label').replaceChildren(...[...colors.keys()].map(s=>new Option(s,s)))
  $('markerInputs').replaceChildren(...fields.map((f,i)=>{
    const label=el('label','',f.title)
    const input=Object.assign(el('input'),{id:i<2?f.id:'extra'+i,placeholder:i===1?'Names, comma separated':'Type or select',maxLength:180,autocomplete:'off'})
    const list=el('datalist')
    list.id='choices'+i
    input.dataset.field=f.id
    input.setAttribute('list',list.id)
    const choices=suggestions(tasks(),f.id)
    for(const choice of choices)list.append(new Option(choice,choice))
    if(i===1){
      input.oninput=()=>{
        const prefix=input.value.slice(0,input.value.lastIndexOf(',')+1)
        const used=prefix.split(',').map(fold)
        list.replaceChildren(...choices.filter(s=>!used.includes(fold(s))).map(s=>new Option(s,prefix?prefix+' '+s:s)))
      }
    }
    input.value=t?values(t,f.id).join(', '):picks.get(f.id)||''
    label.append(input,list)
    return label
  }))
}
function markerData(){
  const markers={...editing?.markers}
  for(const input of $('markerInputs').querySelectorAll('input')){
    if(input.dataset.field.startsWith('field:'))markers[input.dataset.field]=clean(input.value)
  }
  return {project:clean($('project').value),markers}
}
function markerChips(t,meta){
  for(const f of fields){
    for(const text of values(t,f.id)){
      const chip=el('span','task-label-chip marker',text)
      chip.title=f.title
      chip.setAttribute('aria-label',f.title+' · '+text)
      meta.append(chip)
    }
  }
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
window.addEventListener('storage',e=>{if(e.key==='andy.session'&&(session()?.id||'local')!==account)location.reload();if(e.key===optionKey){options=read(optionKey,[]);render()}if(e.key===key){records=read(key,[]);render()}})
window.addEventListener('online',sync)
window.addEventListener('offline',status)
document.addEventListener('visibilitychange',()=>{tick();sync()})
if(location.hash.startsWith('#group=')){views.add('Group Tasks');filter='all';if(!session())settings()}
render();midnight();sync()
setInterval(sync,20000)
if('serviceWorker' in navigator){
  const sw=navigator.serviceWorker
  sw.register('./sw.js',{updateViaCache:'none'}).then(reg=>{
    let requested=false,controlled=!!sw.controller
    const check=()=>{if(reg.waiting&&sw.controller)$('upgrade').hidden=false}
    check()
    reg.addEventListener('updatefound',()=>reg.installing?.addEventListener('statechange',check))
    $('upgrade').onclick=()=>{
      if(document.querySelector('dialog[open]'))return
      if(!reg.waiting)return location.reload()
      requested=true
      reg.waiting.postMessage('activate')
    }
    sw.addEventListener('controllerchange',()=>{
      if(requested&&!document.querySelector('dialog[open]'))location.reload()
      else if(controlled)$('upgrade').hidden=false
      controlled=true
    })
    const update=()=>{if(navigator.onLine&&!document.hidden)reg.update().catch(()=>{})}
    document.addEventListener('visibilitychange',update)
    setInterval(update,3600000)
  }).catch(()=>notice('Offline app unavailable on this device.'))
}
