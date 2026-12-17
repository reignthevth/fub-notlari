import {Notice, fresh, seal, unseal, readBackup, combine, question, states, connect, storage, validImage} from "./vault.js"

const $ = id=>document.getElementById(id)
const show = (id,on)=>{$(id).hidden=!on}
const say = (id,msg)=>{$(id).textContent=msg}
const val = id=>$(id).value
const folded = s=>s.toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ı/g,"i").replace(/ß/g,"ss")
const fields=["sheet","code","topic","question","answer","lesson","state"]
let db,bytes,session,items=[],editing=-1,photo="",restore=false,busy=false,epoch=0,idle=0
const pause=300000
function touch(){
  if(!session)return
  if(Date.now()-idle>=pause){lock();return}
  idle=Date.now()
}
function checkIdle(){if(session&&Date.now()-idle>=pause)lock()}
for(const event of ["pointerdown","keydown","input","wheel","touchmove"])document.addEventListener(event,touch,{capture:true,passive:true})
setInterval(checkIdle,5000)
document.addEventListener("visibilitychange",checkIdle)
window.addEventListener("pageshow",checkIdle)
window.addEventListener("pagehide",()=>{lock();$("auth").reset()})

function gate(){
  show("gate",true); show("vault",false);show("tools",false)
  const create=!bytes&&!restore
  show("pickWrap",restore);$("pick").required=restore
  show("repeatWrap",create);$("repeat").required=create
  show("mode",!bytes)
  $("pass").autocomplete=create?"new-password":"current-password"
  $("auth").reset()
  const action=create?"Arşiv oluştur":restore?"Yedeği aç":"Kilidi aç"
  say("gateHeading",action);say("go",action);say("gateNotice","")
  say("mode",restore?"Yeni arşiv oluştur":"Yedekten geri yükle")
  say("guide",create?"Başka yerde kullanmadığın, en az 12 karakterli uzun bir parola belirle. Parola unutulursa kurtarılamaz. Tarayıcı verileri silinirse yalnızca yedeğinle geri dönebilirsin.":restore?"Bu tarayıcıya şifreli yedekten kopya ekle. Yedeği oluşturduğun parolayı kullan.":"Bu tarayıcıdaki arşivinin parolasını gir. Arşiv 5 dakika işlem yapılmazsa kilitlenir.")
}
function lock(){
  epoch++;session=null;items=[];idle=0;restore=false
  for(const id of ["edit","importBox"])if($(id).open)$(id).close()
  clearEntry();$("importForm").reset();$("search").value=""
  $("items").querySelectorAll("img").forEach(img=>setImage(img,""))
  $("items").replaceChildren();$("sheetFilter").replaceChildren();$("statusFilter").value=""
  for(const id of ["counts","notice","formError","importError"])say(id,"")
  if(db)gate()
}
$("lock").onclick=lock
$("mode").onclick=()=>{if(!busy){restore=!restore;gate()}}
function disable(value){
  busy=value
  for(const id of ["save","go","confirmImport","add","merge","mode","backup","cancel","cancelImport","photo","removePhoto"])$(id).disabled=value
}
async function run(target,action){
  if(busy)return
  const stamp=epoch
  disable(true);say(target,"")
  try{await action(()=>stamp===epoch)}
  catch(e){
    if(stamp===epoch)say(target,e instanceof Notice?e.message:"İşlem tamamlanamadı. Bu tarayıcının site verilerine izin verdiğini ve yeterli alan olduğunu kontrol et.")
  }finally{disable(false)}
}
$("auth").onsubmit=e=>{
  e.preventDefault()
  run("gateNotice",async active=>{
    let secret=val("pass"),snapshot=bytes,opened
    if(!bytes&&!restore){
      if(secret!==val("repeat"))throw new Notice("İki parola aynı olmalı.")
      const created=await fresh(secret)
      opened={session:created,items:[]}
      snapshot=await seal(created,[])
    }else{
      if(restore)snapshot=await readBackup($("pick").files[0])
      opened=await unseal(secret,snapshot)
    }
    if(!active())return
    if(!bytes){
      await storage(db,null,snapshot)
      if(!active()){bytes=snapshot;gate();return}
    }
    bytes=snapshot;session=opened.session;items=opened.items;idle=Date.now()
    $("auth").reset()
    try{localStorage.setItem("fub-notlari-data-link","1")}catch{}
    show("gate",false);show("tools",true);show("vault",true)
    render()
  }).finally(()=>{$("pass").value="";$("repeat").value=""})
}
async function save(next,active){
  const encrypted=await seal(session,next)
  if(!active())return false
  await storage(db,bytes,encrypted)
  if(!active()){
    bytes=encrypted;gate()
    return false
  }
  bytes=encrypted;items=next
  return true
}
function node(tag,text,cls){
  const el=document.createElement(tag)
  if(text!==undefined)el.textContent=text
  if(cls)el.className=cls
  return el
}
function button(text,action,cls){
  const b=node("button",text,cls);b.type="button";b.onclick=()=>{if(!busy&&session)action()}
  return b
}
function imageURL(data){
  const [head,b64]=data.split(",")
  const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0))
  return URL.createObjectURL(new Blob([bytes],{type:head.slice(5,-7)}))
}
function setImage(element,data){
  if(element.src.startsWith("blob:"))URL.revokeObjectURL(element.src)
  element.removeAttribute("src")
  if(data)element.src=imageURL(data)
}
function render(){
  const sheets=$("sheetFilter"),oldSheet=sheets.value
  const ids=[...new Set(items.map(item=>item.sheet))].sort((a,b)=>a-b)
  sheets.replaceChildren(new Option("Tümü",""),...ids.map(n=>new Option("Föy "+n,String(n))))
  if(ids.includes(Number(oldSheet)))sheets.value=oldSheet
  const list=$("items"),term=folded(val("search").trim()),state=val("statusFilter")
  list.querySelectorAll("img").forEach(img=>setImage(img,""))
  list.replaceChildren()
  let shown=0
  items.forEach((q,i)=>{
    if(sheets.value&&q.sheet!==Number(sheets.value)||state&&q.state!==state||
       !folded(fields.map(f=>q[f]).join(" ")).includes(term))return
    shown++
    const card=node("article"),title=node("div",undefined,"heading")
    title.append(node("span","Föy "+q.sheet+(q.code?" · "+q.code:""),"label"),node("span",q.state,"pill"))
    card.append(title,node("h3",q.topic))
    if(q.question)card.append(node("p",q.question))
    if(q.image){
      const img=node("img");img.alt="Soru görseli";img.loading="lazy"
      setImage(img,q.image);card.append(img)
    }
    if(q.answer||q.lesson){
      const d=node("details");d.append(node("summary","Çözüm ve öğrenme notu"))
      for(const [text,label] of [[q.answer,"ÇÖZÜM"],[q.lesson,"NE ÖĞRENDİM?"]]){
        if(!text)continue
        const part=node("div")
        part.append(node("span",label,"label"),node("p",text));d.append(part)
      }
      card.append(d)
    }
    const actions=node("div",undefined,"tools"),select=node("select")
    select.setAttribute("aria-label",q.topic+" çalışma durumu")
    states.forEach(s=>select.add(new Option(s,s)));select.value=q.state
    select.onchange=()=>{
      if(busy){select.value=q.state;return}
      run("notice",async active=>{
        const next=items.slice();next[i]={...q,state:select.value}
        if(await save(next,active))render()
      }).finally(()=>{select.value=q.state})
    }
    actions.append(select,button("Düzenle",()=>openEntry(i)),button("Sil",()=>{
      if(!confirm("Bu soru, görseli ve çözümü bu arşivden silinsin mi?"))return
      run("notice",async active=>{
        if(await save(items.filter((_,k)=>k!==i),active)){render();say("notice","Soru silindi.")}
      })
    },"plain danger"))
    card.append(actions);list.append(card)
  })
  say("counts",shown+" / "+items.length+" soru · "+items.filter(q=>q.state==="Çözdüm").length+" çözüldü")
  if(!shown){
    const deck=node("div");deck.id="empty"
    deck.append(node("h2",items.length?"Eşleşme yok":"İlk sorunu ekle"),
      node("p",items.length?"Farklı bir konu ara veya filtreleri kaldır.":"Metin yazabilir veya ekran görüntüsü ekleyebilirsin.","small"),
      items.length?button("Filtreleri temizle",()=>{clearFilters();render()}):button("Yeni Übung sorusu",()=>openEntry(-1),"primary"))
    list.append(deck)
  }
}
function clearFilters(){
  for(const id of ["search","sheetFilter","statusFilter"])$(id).value=""
}
$("search").oninput=render
$("sheetFilter").onchange=$("statusFilter").onchange=render
function preview(data){
  photo=data;setImage($("image"),photo);show("preview",!!photo)
}
function clearEntry(){
  $("entry").reset();editing=-1;preview("");say("formError","")
}
function openEntry(i){
  if(!session||busy)return
  clearEntry();editing=i
  say("editTitle",i<0?"Yeni soru":"Soruyu düzenle")
  $("sheet").value=val("sheetFilter")||1
  if(i>=0){for(const id of fields)$(id).value=items[i][id];preview(items[i].image)}
  $("edit").showModal()
}
$("add").onclick=()=>openEntry(-1)
$("edit").onclose=clearEntry
$("edit").oncancel=$("importBox").oncancel=e=>{if(busy)e.preventDefault()}
$("cancel").onclick=()=>$("edit").close()
$("removePhoto").onclick=()=>{preview("");$("photo").value=""}
$("photo").onchange=()=>{
  const file=$("photo").files[0]
  if(!file)return
  run("formError",async active=>{
    $("photo").value=""
    if(file.size>4000000||!/^image\/(png|jpeg|webp)$/.test(file.type))throw new Notice("4 MB veya daha küçük PNG, JPEG ya da WebP seç.")
    const data=await new Promise((ok,fail)=>{
      const r=new FileReader()
      r.onload=()=>ok(r.result);r.onerror=()=>fail(r.error);r.readAsDataURL(file)
    })
    if(!validImage(data))throw new Notice("Resim okunamadı.")
    let bitmap
    try{bitmap=await createImageBitmap(file)}catch{throw new Notice("Resim okunamadı.")}
    const pixels=bitmap.width*bitmap.height;bitmap.close()
    if(pixels>20000000)throw new Notice("En fazla 20 megapiksel bir görsel seç.")
    if(active())preview(data)
  })
}
$("entry").onsubmit=e=>{
  e.preventDefault()
  run("formError",async active=>{
    const item=question({...Object.fromEntries(fields.map(id=>[id,val(id)])),sheet:Number(val("sheet")),image:photo})
    const next=items.slice()
    if(editing<0)next.unshift(item)
    else next[editing]=item
    if(await save(next,active)){
      $("edit").close();clearFilters();render()
      say("notice","Soru şifrelenerek bu tarayıcıya kaydedildi.")
    }
  })
}
$("backup").onclick=()=>{
  if(!session||busy)return
  const a=node("a")
  a.href=URL.createObjectURL(new Blob([bytes],{type:"application/octet-stream"}))
  a.download="fub-"+new Date().toISOString().slice(0,10)+".fub"
  document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  say("notice","Yedek için indirme başlatıldı. Dosyayı ve parolanı ayrı yerlerde sakla.")
}
$("merge").onclick=()=>{say("importError","");$("importBox").showModal()}
$("cancelImport").onclick=()=>$("importBox").close()
$("importBox").onclose=()=>$("importForm").reset()
$("importForm").onsubmit=e=>{
  e.preventDefault()
  run("importError",async active=>{
    const imported=await unseal(val("otherPass"),await readBackup($("other").files[0]))
    if(!active())return
    const next=combine(items,imported.items),n=next.length-items.length
    if(!n||await save(next,active)){
      $("importBox").close();clearFilters();render();say("notice",n+" yeni soru eklendi.")
    }
  }).finally(()=>{$("otherPass").value=""})
}
async function init(){
  try{
    if(window.top!==window.self||!window.isSecureContext||!crypto.subtle||!window.indexedDB)throw Error()
    db=await connect();bytes=await storage(db);gate()
  }catch{say("fatal","Arşiv açılamadı. Sayfayı doğrudan HTTPS ile aç ve bu site için tarayıcı depolamasına izin ver.")}
}
init()
