// File format v1: magic | salt (16) | nonce (12) | AES-GCM ciphertext and tag.
// No passphrases, keys, or question metadata are persisted separately.
const enc = new TextEncoder()
const magic = enc.encode("FUB1")
const max = 32 * 1024 * 1024
export const states = ["Yeni", "Tekrar et", "Çözdüm"]
export class Notice extends Error {}

export function validImage(s) {
  return typeof s === "string" && (s === "" ||
    (s.length <= 5600000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(s)))
}
export function question(q) {
  const limits = {code:50,topic:110,question:12000,answer:16000,lesson:4000}
  const bad = () => { throw new Notice("Soru alanlarını ve görsel biçimini kontrol et.") }
  if (!q || !Number.isInteger(q.sheet) || q.sheet < 1 || q.sheet > 999 ||
      !states.includes(q.state) || !validImage(q.image)) bad()
  const item = {sheet:q.sheet, state:q.state, image:q.image}
  for (const [k,n] of Object.entries(limits)) {
    if (typeof q[k] !== "string" || q[k].length > n) bad()
    item[k] = q[k].trim()
  }
  if (!item.topic || (!item.question && !item.image)) {
    throw new Notice("Bir konu ve soru metni veya görseli ekle.")
  }
  return item
}
async function derive(secret,salt) {
  const raw = await crypto.subtle.importKey("raw",enc.encode(secret),"PBKDF2",false,["deriveKey"])
  return crypto.subtle.deriveKey({name:"PBKDF2", hash:"SHA-256", salt, iterations:600000},
    raw,{name:"AES-GCM",length:256},false,["encrypt","decrypt"])
}
export async function fresh(secret) {
  if(secret.trim().length<12) throw new Notice("En az 12 karakterli uzun bir parola seç.")
  const salt=crypto.getRandomValues(new Uint8Array(16))
  return {key:await derive(secret,salt),salt}
}
export async function seal(session,items) {
  const plain=enc.encode(JSON.stringify(items.map(question)))
  if(plain.length+48>max || items.length>3000) throw new Notice("32 MB veya 3000 soru sınırı aşıldı. Daha küçük görseller kullan.")
  const head=new Uint8Array(32)
  head.set(magic)
  head.set(session.salt,4)
  const iv=crypto.getRandomValues(head.subarray(20))
  const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:head},session.key,plain)
  const file=new Uint8Array(32+encrypted.byteLength)
  file.set(head)
  file.set(new Uint8Array(encrypted),32)
  return file
}
export async function unseal(secret,bytes) {
  if(!(bytes instanceof Uint8Array)||bytes.length<50||bytes.length>max||magic.some((v,i)=>bytes[i]!==v))
    throw new Notice("Geçerli bir FUB yedeği seç.")
  const salt=bytes.slice(4,20),key=await derive(secret,salt)
  let items
  try{
    const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.slice(20,32),additionalData:bytes.slice(0,32)},key,bytes.slice(32))
    items=JSON.parse(new TextDecoder().decode(plain))
    if(!Array.isArray(items)||items.length>3000)throw Error()
  }catch{throw new Notice("Parola yanlış veya arşiv bozuk. Kayıtlara dokunulmadı.")}
  return {session:{salt,key},items:items.map(question)}
}
export async function readBackup(file) {
  if(!file || file.size>max) throw new Notice("En fazla 32 MB boyutunda bir .fub dosyası seç.")
  return new Uint8Array(await file.arrayBuffer())
}
export function combine(current, incoming) {
  const seen=new Set(current.map(x=>JSON.stringify(question(x))))
  const additions=incoming.filter(item=>{
    const token=JSON.stringify(question(item))
    if(seen.has(token))return false
    seen.add(token)
    return true
  })
  return [...additions,...current]
}

export function connect(){
  return new Promise((ok,fail)=>{
    const request=indexedDB.open("fub-notlari-vault-v1",1)
    request.onupgradeneeded=()=>request.result.createObjectStore("vault")
    request.onerror=()=>fail(request.error)
    request.onsuccess=()=>ok(request.result)
  })
}
// Compare the previous nonce inside the same transaction as the write.
// This also protects an existing vault when two tabs try to create one.
export function storage(db,previous,next){
  return new Promise((ok,fail)=>{
    const tx=db.transaction("vault",next?"readwrite":"readonly")
    const store=tx.objectStore("vault"), read=store.get("sealed")
    let result,conflict
    tx.onabort=()=>fail(conflict||tx.error)
    tx.oncomplete=()=>ok(result)
    read.onsuccess=()=>{
      result=read.result
      if(!next)return
      if((!result)!==(!previous) || (result && (result.length!==previous.length||
          result.subarray(0,32).some((n,i)=>n!==previous[i])))){
        conflict=new Notice("Arşiv başka bir sekmede değişti. Sayfayı yenileyip yeniden aç.")
        tx.abort()
        return
      }
      store.put(next,"sealed")
      result=next
    }
  })
}
