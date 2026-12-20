// prepare.mjs mounts the shared and public source trees at the WebView root.
const local = typeof window === 'undefined'
const {readingHref} = await import(local ? '../../../src/public/study/reader-model.mjs' : '/study/reader-model.mjs')
const {workspaceHref} = await import(local ? '../../../src/public/study/navigation.mjs' : '/study/navigation.mjs')
const {studyDay,studyFor} = await import(local ? '../../../src/shared/model.mjs' : '/shared/model.mjs')
const {getActiveDayStartHour,getActiveTimeZone,setActiveDayStartHour,setActiveTimeZone,shiftDay} =
  await import(local ? '../../../src/shared/data.mjs' : '/shared/data.mjs')

// studyFor uses the process-wide calendar. Only change it during the synchronous calculation.
function summarize(snapshot,date,zone,hour){
  const previousZone=getActiveTimeZone(),previousHour=getActiveDayStartHour()
  try{
    setActiveTimeZone(zone)
    setActiveDayStartHour(hour)
    return studyFor(snapshot,date)
  }finally{
    setActiveTimeZone(previousZone)
    setActiveDayStartHour(previousHour)
  }
}

export function connectStudy(desktop,request=globalThis.fetch){
  const active=()=>desktop.app?.state?.timer?.active||desktop.sharedActive?.()
  const current=()=>desktop.bridge('current')
  const sessionPath=id=>'/api/data/study_sessions?id=eq.'+encodeURIComponent(id)
  async function lookup(id){
    const response=await request(sessionPath(id))
    if(!response.ok)throw Error('Session unavailable')
    return (await response.json()).find(row=>row.id===id)
  }
  async function stillPaired(owner,id){
    const workspace=await current()
    return owner===desktop.owner()&&workspace?.paired&&workspace.id===id
  }
  desktop.activeRefs=()=>{
    const timer=active()
    if(!timer?.id)return []
    const refs=[{kind:'session',id:timer.id}]
    if(timer.topicId)refs.push({kind:'topic',id:timer.topicId})
    return refs
  }
  desktop.followReference=async(ref,expectedFolder)=>{
    const owner=desktop.owner(),folder=await current()
    if(!owner||!folder?.paired||(expectedFolder&&folder.id!==expectedFolder))return false
    let project='odd-subject',route
    if(ref.kind==='session'){
      project='focus'
      if(active()?.id===ref.id)route={hash:'#timer'}
      else{
        const row=await lookup(ref.id)
        if(!row)return false
        const prefs=desktop.profile.values
        const day=Number.isFinite(row.started)
          ?studyDay(row.started,prefs.timeZone||'Asia/Singapore',prefs.dayStartHour??5):row.date
        if(!day)return false
        route={search:'?'+new URLSearchParams({day,linkedSession:ref.id}),hash:'#calendar'}
      }
    }else if(ref.kind==='reader'){
      let href
      try{href=readingHref(ref.materialId,ref.page,ref.anchorId)}
      catch{href=readingHref(ref.materialId,ref.page)}
      route=new URL(workspaceHref(href),'tauri://localhost/')
    }else if(ref.kind==='topic')route={search:'?view=pustaka&topic='+encodeURIComponent(ref.id)}
    else return false
    if(!await stillPaired(owner,folder.id))return false
    return desktop.switchProject(project,route)
  }
  desktop.studySummary=async(day,refs,expectedFolder)=>{
    const owner=desktop.owner(),folder=await current()
    if(!owner||!folder?.paired||!desktop.loadStudyDay||desktop.profile.pendingStudy||
       (expectedFolder&&folder.id!==expectedFolder))throw Error('Study unavailable')
    const prefs=desktop.profile.values
    const zone=prefs.timeZone||'Asia/Singapore',hour=prefs.dayStartHour??5
    const civil=!!day&&prefs.dailyCalendar&&hour!==0
    const date=day||studyDay(Date.now(),zone,hour)
    const {snapshot,remoteDraft}=await desktop.loadStudyDay(date)
    let data=snapshot
    if(civil){
      // The calendar API partitions its weeks by study day. Midnight can fall in the previous week.
      const previous=await desktop.loadStudyDay(shiftDay(date,-1))
      const merged=new Map([...previous.snapshot.sessions,...snapshot.sessions].map(row=>[row.id,row]))
      data={...snapshot,sessions:[...merged.values()]}
    }
    const summary=summarize(data,date,zone,civil?0:hour)
    const sessions=new Set(data.sessions.map(s=>s.id))
    const missing=new Set(refs.filter(r=>r.kind==='session'&&!sessions.has(r.id)).map(r=>r.id))
    for(const id of [...missing].slice(0,25)){
      if(await lookup(id))sessions.add(id)
    }
    let topics
    if(refs.some(r=>r.kind==='topic')){
      const response=await request('/api/data/odd_library_workspaces')
      if(!response.ok)throw Error('Topics unavailable')
      topics=((await response.json())[0]?.data?.topics||[]).filter(t=>!t.archived).map(t=>t.id)
    }
    if(desktop.profile.pendingStudy||!await stillPaired(owner,folder.id))throw Error('Study context changed')
    return {seconds:summary.durationSeconds,count:summary.sessions.length,daySessions:summary.sessions.map(s=>s.id),
      sessions:[...sessions],topics,active:remoteDraft?.timer?.active?.id}
  }
}
