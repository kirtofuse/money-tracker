"use strict";
const $ = id => document.getElementById(id);
const CATS = {
  expense: [["อาหาร","🍜"],["เดินทาง","🚗"],["ช้อปปิ้ง","🛍️"],["บ้านและบิล","🏠"],["สุขภาพ","💊"],["บันเทิง","🎮"],["การศึกษา","📚"],["อื่น ๆ","•"]],
  income: [["เงินเดือน","💼"],["รายได้เสริม","✦"],["ธุรกิจ","🏪"],["ดอกเบี้ย/ปันผล","💰"],["ของขวัญ","🎁"],["อื่น ๆ","•"]]
};
const COLORS=["#2f8b63","#69a99b","#e3a26d","#9cb56d","#a58bc5","#d48281","#7694b9","#bdc7bf"];
const money = n => new Intl.NumberFormat("th-TH",{style:"currency",currency:"THB",minimumFractionDigits:2}).format(n/100);
const compact = n => new Intl.NumberFormat("th-TH",{notation:"compact",maximumFractionDigits:1}).format(n/100);
const today = () => {const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-")};
const humanMonth=m=>new Intl.DateTimeFormat("th-TH",{month:"long",year:"numeric"}).format(new Date(m+"-01T12:00:00"));
const humanDate=d=>new Intl.DateTimeFormat("th-TH",{day:"numeric",month:"short",year:"numeric"}).format(new Date(d+"T12:00:00"));
const monthShift=(m,delta)=>{let [y,n]=m.split("-").map(Number);let d=new Date(y,n-1+delta,1);return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")};
const shortMonth=m=>new Intl.DateTimeFormat("th-TH",{month:"short"}).format(new Date(m+"-01T12:00:00"));
const read=(k,fallback)=>{try{return JSON.parse(localStorage.getItem(k))??fallback}catch{return fallback}};
const put=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
const localKey="money-tracker:local:v1", configKey="money-tracker:config:v1", modeKey="money-tracker:mode:v1";
let rows=[], month=today().slice(0,7), view="overview", type="expense", editId=null, mode=read(modeKey,"setup"), client=null, user=null, authSub=null, busy=false, loadNumber=0, authGeneration=0, sdkPromise=null;
let config=read(configKey,window.MONEY_TRACKER_CONFIG||{url:"",key:""});
if(config.url&&config.key&&mode!=="local")mode="cloud";
if(!["setup","local","cloud"].includes(mode))mode="setup";
const elements = (tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
function tell(text,error=false){const el=$("notice");el.textContent=text;el.hidden=false;el.classList.toggle("error",error);window.scrollTo({top:0,behavior:"smooth"})}
function clearTell(){$("notice").hidden=true}
function showView(name,scroll=true){if(!["overview","transactions","reports","settings"].includes(name))return;view=name;document.querySelectorAll(".view").forEach(v=>v.hidden=v.id!==name);document.querySelectorAll(".nav[data-view]").forEach(b=>{b.classList.toggle("active",b.dataset.view===name);b.setAttribute("aria-current",b.dataset.view===name?"page":"false")});$("pageTitle").textContent={overview:"ภาพรวมการเงิน",transactions:"รายการทั้งหมด",reports:"รายงาน",settings:"ตั้งค่า"}[name];if(scroll)window.scrollTo({top:0,behavior:"smooth"});render();}
function setMonth(m){if(!/^\d{4}-\d{2}$/.test(m))return;month=m;render()}
function monthly(m=month){return rows.filter(r=>r.entry_date.slice(0,7)===m)}
function sums(data){let income=0,expense=0,ic=0,ec=0;for(const r of data){if(r.type==="income"){income+=Number(r.amount_cents);ic++}else{expense+=Number(r.amount_cents);ec++}}return{income,expense,ic,ec,balance:income-expense}}
function breakdown(data){const map=new Map();for(const r of data)if(r.type==="expense")map.set(r.category,(map.get(r.category)||0)+Number(r.amount_cents));return [...map].sort((a,b)=>b[1]-a[1])}
function updateConnection(){
  const online=mode==="cloud"&&!!user;
  document.querySelector(".privacy").classList.toggle("online",online);
  $("sideMode").textContent=online?"บันทึกออนไลน์":mode==="local"?"เฉพาะเครื่องนี้":"ยังไม่ได้เข้าสู่ระบบ";
  $("sideDetail").textContent=online?"บัญชีส่วนตัว":mode==="local"?"ไม่ซิงก์ข้ามอุปกรณ์":"ตั้งค่าเพื่อเริ่มบันทึก";
  $("connectBanner").hidden=online;
  $("bannerText").textContent=mode==="local"?"กำลังบันทึกในเบราว์เซอร์เครื่องนี้เท่านั้น ยังไม่ซิงก์กับอุปกรณ์อื่น":mode==="cloud"?"เข้าสู่ระบบเพื่อดูและบันทึกข้อมูลของบัญชีคุณ":"เชื่อมต่อบัญชีคลาวด์เพื่อบันทึกข้อมูลและเปิดได้ทุกอุปกรณ์";
  $("accountPanel").replaceChildren(elements("p","muted",online?"เข้าสู่ระบบด้วย "+(user.email||"บัญชีของคุณ"):mode==="local"?"โหมดเฉพาะเครื่องนี้ (ไม่ซิงก์)":"ยังไม่ได้เข้าสู่ระบบ"));
  $("authForm").hidden=!client||!!user;
  $("logout").hidden=!user;
  $("localMode").hidden=mode==="local"||!!user;
  $("refresh").disabled=mode!=="cloud"||!user||busy;
}
function render(){
  $("todayLabel").textContent=new Intl.DateTimeFormat("th-TH",{weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(new Date());
  for(const id of ["month","listMonth","reportMonth"])$(id).value=month;
  const data=monthly(),s=sums(data);
  $("balance").textContent=money(s.balance);$("income").textContent=money(s.income);$("expense").textContent=money(s.expense);
  $("balanceStatus").textContent=s.balance<0?"รายจ่ายมากกว่ารายรับ":"รายรับ − รายจ่าย";
  $("balanceMonth").textContent=humanMonth(month);
  $("incomeCount").textContent=s.ic+" รายการ";$("expenseCount").textContent=s.ec+" รายการ";
  drawBars();drawDonut(data,s.expense);renderList($("recent"),sorted(data).slice(0,5));renderTransactions();renderReport(data,s);updateConnection();
}
function sorted(data){return [...data].sort((a,b)=>b.entry_date.localeCompare(a.entry_date)||String(b.created_at||"").localeCompare(String(a.created_at||""))||String(b.id).localeCompare(String(a.id)))}
function drawBars(){
  const months=Array.from({length:6},(_,i)=>monthShift(month,i-5));
  const stats=months.map(m=>sums(monthly(m)));
  const max=Math.max(10000,...stats.flatMap(s=>[s.income,s.expense]));
  const scale=Math.ceil(max/Math.pow(10,Math.floor(Math.log10(max))))*Math.pow(10,Math.floor(Math.log10(max)));
  const root=$("barChart"), labels=elements("div","bar-scale"), groups=elements("div","bar-groups");root.replaceChildren(labels,groups);
  for(let i=4;i>=0;i--)labels.append(elements("span","",compact(scale*i/4)));
  months.forEach((m,i)=>{let group=elements("div","bar-group"),bars=elements("div","bars");for(const [key,cls,label] of [["income","in","รายรับ"],["expense","out","รายจ่าย"]]){const bar=elements("div","bar "+cls);bar.style.height=(stats[i][key]/scale*100)+"%";bar.title=humanMonth(m)+" · "+label+" "+money(stats[i][key]);bar.setAttribute("aria-label",bar.title);bars.append(bar)}group.append(bars,elements("div","bar-month",shortMonth(m)));groups.append(group)});
}
function drawDonut(data,total){
  const cats=breakdown(data),legend=$("categories"), donut=$("donut");legend.replaceChildren();$("donutTotal").textContent=money(total);
  if(!cats.length){donut.style.background="#e5ebe7";legend.append(elements("p","muted","ยังไม่มีรายจ่ายในเดือนนี้"));return}
  let offset=0;const pieces=[];
  cats.forEach(([name,amount],i)=>{const color=COLORS[i%COLORS.length], next=offset+amount/total*100;pieces.push(color+" "+offset+"% "+next+"%");offset=next;const line=elements("div","cat-line"),dot=elements("i");dot.style.background=color;line.append(dot,elements("span","",name),elements("b","",Math.round(amount/total*100)+"%"));legend.append(line)});
  donut.style.background="conic-gradient("+pieces.join(",")+")";
}
function renderList(root,data){
  root.replaceChildren();
  if(!data.length){const empty=elements("div","empty");empty.append(elements("span","","↔"),elements("b","","ยังไม่มีรายการ"),elements("div","","เพิ่มรายรับหรือรายจ่ายเพื่อเริ่มบันทึก"));root.append(empty);return}
  for(const r of data){const row=elements("div","tx-row");const icon=elements("span","tx-icon",(CATS[r.type]||[]).find(c=>c[0]===r.category)?.[1]||"•");const main=elements("div","tx-main");main.append(elements("div","tx-title",r.description),elements("div","tx-meta",r.category+(r.note?" · "+r.note:"")));const right=elements("div","tx-amount "+r.type,(r.type==="income"?"+":"−")+money(r.amount_cents));right.append(elements("div","tx-date",humanDate(r.entry_date)));const edit=elements("button","tx-edit","✎");edit.type="button";edit.setAttribute("aria-label","แก้ไข "+r.description);edit.onclick=e=>{e.stopPropagation();openEntry(r)};row.append(icon,main,right,edit);row.onclick=()=>openEntry(r);root.append(row)}
}
function filtered(){const q=$("search").value.trim().toLocaleLowerCase(), f=$("typeFilter").value;return sorted(monthly().filter(r=>(f==="all"||r.type===f)&&(!q||[r.description,r.category,r.note].join(" ").toLocaleLowerCase().includes(q))))}
function renderTransactions(){const data=filtered();$("listCount").textContent=humanMonth(month)+" · "+data.length+" รายการ";renderList($("allTransactions"),data)}
function renderReport(data,s){
  $("reportPeriod").textContent=humanMonth(month);const root=$("reportSummary"),catRoot=$("reportCats");root.replaceChildren();catRoot.replaceChildren();
  for(const [label,val,cls] of [["รายรับรวม",money(s.income),"income"],["รายจ่ายรวม",money(s.expense),"expense"],["ยอดคงเหลือ",money(s.balance),s.balance<0?"expense":"income"],["สัดส่วนเงินคงเหลือ",s.income>0?(s.balance/s.income*100).toFixed(1)+"%":"—",""]]){let row=elements("div","report-row");row.append(elements("span","",label),elements("strong",cls,val));root.append(row)}
  let cats=breakdown(data);if(!cats.length){catRoot.append(elements("p","empty","ยังไม่มีข้อมูลรายจ่าย"));return}
  for(let i=0;i<cats.length;i++){const [name,amount]=cats[i],cat=elements("div","report-cat"), row=elements("div","report-row"), track=elements("div","progress"),bar=elements("div");row.append(elements("span","",name),elements("strong","",money(amount)));bar.style.width=amount/s.expense*100+"%";bar.style.background=COLORS[i%COLORS.length];track.append(bar);cat.append(row,track);catRoot.append(cat)}
}
function chooseType(t,keep){type=t;document.querySelectorAll("[data-type]").forEach(b=>{b.classList.toggle("selected",b.dataset.type===t);b.setAttribute("aria-pressed",b.dataset.type===t?"true":"false")});$("category").replaceChildren();for(const [name] of CATS[t]){let o=elements("option","",name);o.value=name;$("category").append(o)}if(keep&&CATS[t].some(c=>c[0]===keep))$("category").value=keep}
function openEntry(r=null){
  if(mode!=="local"&&!user){showView("settings");tell("กรุณาเข้าสู่ระบบก่อนเพิ่มรายการ หรือเลือกใช้งานเฉพาะเครื่องนี้");return}
  editId=r?.id||null;$("entryForm").reset();$("entryError").hidden=true;$("dialogTitle").textContent=r?"แก้ไขรายการ":"เพิ่มรายการ";chooseType(r?.type||"expense",r?.category);$("amount").value=r?(r.amount_cents/100).toFixed(2):"";$("description").value=r?.description||"";$("date").value=r?.entry_date||today();$("note").value=r?.note||"";$("deleteEntry").hidden=!r;$("entryDialog").showModal();
}
function entryError(msg){$("entryError").textContent=msg;$("entryError").hidden=false}
function setBusy(v){busy=v;for(const id of ["saveEntry","deleteEntry","login","signup","logout"])$(id).disabled=v;updateConnection()}
function newId(){if(crypto.randomUUID)return crypto.randomUUID();const a=crypto.getRandomValues(new Uint8Array(16));a[6]=(a[6]&15)|64;a[8]=(a[8]&63)|128;const h=Array.from(a,n=>n.toString(16).padStart(2,"0")).join("");return h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20)}
async function saveEntry(e){
  e.preventDefault();if(busy)return;$("entryError").hidden=true;
  const amount=Math.round(Number($("amount").value)*100), description=$("description").value.trim(),entry_date=$("date").value;
  if(!Number.isSafeInteger(amount)||amount<1||amount>99999999999||!description||!/^\d{4}-\d{2}-\d{2}$/.test(entry_date)){entryError("โปรดกรอกจำนวนเงิน ชื่อรายการ และวันที่ให้ถูกต้อง");return}
  let id=editId||newId(),record={id,type,description,category:$("category").value,amount_cents:amount,entry_date,note:$("note").value.trim()};
  setBusy(true);loadNumber++;
  try{
    if(mode==="local"){let old=rows.find(r=>r.id===id);record.created_at=old?.created_at||new Date().toISOString();const next=rows.filter(r=>r.id!==id);next.push(record);put(localKey,next);rows=next}
    else if(client&&user){let result=editId?await client.from("transactions").update(record).eq("id",id).eq("user_id",user.id).select().single():await client.from("transactions").insert({...record,user_id:user.id}).select().single();if(result.error)throw result.error;rows=[...rows.filter(r=>r.id!==id),result.data]}
    else throw Error("กรุณาเข้าสู่ระบบอีกครั้ง");
    month=entry_date.slice(0,7);$("entryDialog").close();render();tell(editId?"แก้ไขรายการเรียบร้อย":"บันทึกรายการเรียบร้อย"+(mode==="local"?" (เฉพาะเครื่องนี้)":" (ออนไลน์)"));
  }catch(err){entryError("บันทึกไม่สำเร็จ: "+(err.message||"ตรวจสอบการเชื่อมต่อ"))}finally{setBusy(false)}
}
async function removeEntry(){if(!editId||busy||!confirm("ต้องการลบรายการนี้หรือไม่?"))return;setBusy(true);loadNumber++;
  try{if(mode==="local"){let next=rows.filter(r=>r.id!==editId);put(localKey,next);rows=next}else if(client&&user){const {error,data}=await client.from("transactions").delete().eq("id",editId).eq("user_id",user.id).select("id");if(error)throw error;if(!data?.length)throw Error("ไม่พบรายการ");rows=rows.filter(r=>r.id!==editId)}else throw Error("กรุณาเข้าสู่ระบบ");$("entryDialog").close();render();tell("ลบรายการแล้ว")}
  catch(err){entryError("ลบไม่สำเร็จ: "+err.message)}finally{setBusy(false)}
}
function safeCsv(s){let v=String(s??"");if(/^[\s]*[=+\-@\t\r]/.test(v))v="'"+v;return '"'+v.replaceAll('"','""')+'"'}
function exportCSV(){const header=["วันที่","ประเภท","หมวดหมู่","ชื่อรายการ","จำนวนเงิน (บาท)","หมายเหตุ"];const data=filtered();const lines=[header.map(safeCsv).join(","),...data.map(r=>[r.entry_date,r.type==="income"?"รายรับ":"รายจ่าย",r.category,r.description,(r.amount_cents/100).toFixed(2),r.note].map(safeCsv).join(","))];const blob=new Blob(["\ufeff"+lines.join("\r\n")],{type:"text/csv;charset=utf-8"});const url=URL.createObjectURL(blob);let a=document.createElement("a");a.href=url;a.download="money-tracker-"+month+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
// Plain-text report: same filtered records as the transaction history, no download.
function reportAmount(cents) {
  const decimals = Number(cents) % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat("th-TH",{minimumFractionDigits:decimals,maximumFractionDigits:decimals}).format(Number(cents)/100)+" บาท";
}
function reportDate(date) {
  const [year,month,day] = date.split("-");
  return day+"/"+month+"/"+(Number(year)+543);
}
function reportLine(value) {
  return String(value??"").replace(/[\r\n\t]+/g," ").trim();
}
function buildTextReport(data,period,typeFilter="all",query="") {
  const selected = [...data].sort((a,b)=>a.entry_date.localeCompare(b.entry_date)||String(a.created_at||"").localeCompare(String(b.created_at||""))||String(a.id||"").localeCompare(String(b.id||"")));
  const stats = sums(selected);
  const lines = ["สรุปรายรับ–รายจ่าย ประจำเดือน"+humanMonth(period)];
  if(typeFilter!=="all") lines.push("ประเภท: "+(typeFilter==="income"?"รายรับ":"รายจ่าย"));
  if(query.trim()) lines.push("คำค้นหา: "+reportLine(query));
  let previous = null;
  for(const row of selected) {
    if(row.entry_date!==previous){lines.push("","📅 "+reportDate(row.entry_date));previous=row.entry_date}
    lines.push((row.type==="income"?"+ ":"- ")+reportLine(row.description)+"  "+reportAmount(row.amount_cents));
    if(reportLine(row.note))lines.push("  หมายเหตุ: "+reportLine(row.note));
  }
  if(!selected.length)lines.push("","ไม่มีรายการในช่วงที่เลือก");
  lines.push("","-----------------------","รายรับรวม  "+reportAmount(stats.income),"รายจ่ายรวม  "+reportAmount(stats.expense),"เงินคงเหลือ  "+reportAmount(stats.balance),"-----------------------","จำนวนทั้งหมด "+selected.length+" รายการ");
  return lines.join("\n");
}
function showTextReport() {
  const area=$("textReportArea");
  area.value=buildTextReport(filtered(),month,$("typeFilter").value,$("search").value);
  $("textReportStatus").textContent="";
  $("textReportDialog").showModal();
  area.scrollTop=0;
}
async function copyTextReport() {
  const area=$("textReportArea"), status=$("textReportStatus");
  try {
    if(!navigator.clipboard?.writeText)throw Error("Clipboard unavailable");
    await navigator.clipboard.writeText(area.value);
    status.textContent="คัดลอกข้อความแล้ว";
  } catch {
    area.focus();
    area.select();
    area.setSelectionRange(0,area.value.length);
    status.textContent="เลือกข้อความแล้ว กดคัดลอกบนมือถือ หรือ Ctrl+C บนคอมพิวเตอร์";
  }
}

function validConfig(url,key){let u;try{u=new URL(url)}catch{return false}if(u.protocol!=="https:"||!u.hostname.endsWith(".supabase.co")||u.pathname!=="/"||u.username||u.password||u.search||u.hash)return false;
 if(key.startsWith("sb_publishable_"))return true;if(key.startsWith("sb_secret_"))return false;
 try{let payload=key.split(".")[1];let claims=JSON.parse(atob(payload.replace(/-/g,"+").replace(/_/g,"/")));return claims.role==="anon"}catch{return false}
}
function loadSDK(){if(window.supabase)return Promise.resolve();if(!sdkPromise){sdkPromise=new Promise((resolve,reject)=>{const script=document.createElement("script");script.src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";script.onload=()=>window.supabase?resolve():reject(Error("ไม่สามารถโหลด Supabase"));script.onerror=()=>reject(Error("โหลด Supabase ไม่สำเร็จ"));document.head.append(script)}).catch(e=>{sdkPromise=null;throw e})}return sdkPromise}
async function connect(){
 const gen=++authGeneration;loadNumber++;if(authSub)authSub.unsubscribe();authSub=null;client=null;user=null;rows=[];render();
 if(!validConfig(config.url,config.key)){mode="setup";render();tell("กรุณากรอก Project URL และ Publishable/Anon Key ที่ถูกต้อง",true);return}
 try{await loadSDK();if(gen!==authGeneration)return;const active=window.supabase.createClient(config.url,config.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});client=active;
   const {data}=active.auth.onAuthStateChange((event,session)=>{setTimeout(()=>{if(gen!==authGeneration||active!==client)return;const next=session?.user||null;if(mode==="local")return;if(next?.id!==user?.id){rows=[];loadNumber++;}user=next;mode="cloud";render();if(user)loadCloud(false)},0)});authSub=data.subscription;
   const result=await active.auth.getSession();if(gen!==authGeneration)return;if(result.error)throw result.error;user=result.data.session?.user||null;render();if(user)await loadCloud(false);
 }catch(e){if(gen!==authGeneration)return;client=null;user=null;render();tell("เชื่อมต่อไม่สำเร็จ: "+e.message,true)}
}
async function loadCloud(feedback){if(!client||!user||mode!=="cloud")return;let request=++loadNumber, id=user.id,db=client;try{let all=[];for(let start=0;;start+=500){let {data,error}=await db.from("transactions").select("*").eq("user_id",id).order("entry_date",{ascending:false}).order("id",{ascending:false}).range(start,start+499);if(error)throw error;all.push(...data);if(data.length<500)break}if(request!==loadNumber||mode!=="cloud"||user?.id!==id||client!==db)return;rows=all;render();if(feedback)tell("ซิงก์ข้อมูลเรียบร้อย")}catch(err){if(request===loadNumber)tell("โหลดข้อมูลออนไลน์ไม่สำเร็จ: "+err.message,true)}}
async function auth(signup){if(!client||busy)return;if(!$("authForm").reportValidity())return;setBusy(true);
 try{const credentials={email:$("email").value.trim(),password:$("password").value};const result=signup?await client.auth.signUp({...credentials,options:{emailRedirectTo:location.origin+location.pathname}}):await client.auth.signInWithPassword(credentials);if(result.error)throw result.error;$("password").value="";if(result.data.session){rows=[];user=result.data.session.user;mode="cloud";put(modeKey,mode);await loadCloud(false);showView("overview");tell("เข้าสู่ระบบเรียบร้อย")}else if(signup)tell("สมัครบัญชีแล้ว กรุณาตรวจสอบอีเมลเพื่อยืนยันบัญชี")}
 catch(err){tell("ไม่สำเร็จ: "+err.message,true)}finally{setBusy(false)}
}
$("configForm").onsubmit=async e=>{e.preventDefault();if(busy)return;const url=$("projectUrl").value.trim().replace(/\/$/,""),key=$("publicKey").value.trim();if(!validConfig(url,key)){tell("กรุณาใช้ HTTPS Project URL ของ Supabase และ Publishable/Anon Key เท่านั้น",true);return}if(user&&(!confirm("การเปลี่ยนโปรเจกต์จะออกจากบัญชีเดิม ต้องการดำเนินการหรือไม่?")))return;try{if(client&&user)await client.auth.signOut({scope:"local"});config={url,key};put(configKey,config);mode="cloud";put(modeKey,mode);await connect();if(client)tell("บันทึกการเชื่อมต่อแล้ว กรุณาเข้าสู่ระบบ")}catch(err){tell(err.message,true)}};
$("authForm").onsubmit=e=>{e.preventDefault();auth(false)};$("signup").onclick=()=>auth(true);
$("logout").onclick=async()=>{if(!client||busy)return;setBusy(true);try{let {error}=await client.auth.signOut({scope:"local"});if(error)throw error;user=null;rows=[];loadNumber++;render();tell("ออกจากระบบแล้ว")}catch(err){tell("ออกจากระบบไม่สำเร็จ: "+err.message,true)}finally{setBusy(false)}};
$("localMode").onclick=()=>{mode="local";put(modeKey,mode);loadNumber++;rows=read(localKey,[]);showView("overview");tell("เปิดโหมดเฉพาะเครื่องนี้ ข้อมูลจะไม่ซิงก์ออนไลน์")};
document.querySelectorAll("[data-view]").forEach(b=>b.onclick=()=>{clearTell();showView(b.dataset.view)});document.querySelector(".brand").onclick=e=>{e.preventDefault();showView("overview")};
document.querySelectorAll(".prev-month").forEach(b=>b.onclick=()=>setMonth(monthShift(month,-1)));document.querySelectorAll(".next-month").forEach(b=>b.onclick=()=>setMonth(monthShift(month,1)));for(const id of ["month","listMonth","reportMonth"])$(id).onchange=e=>setMonth(e.target.value);
$("search").oninput=renderTransactions;$("typeFilter").onchange=renderTransactions;$("export").onclick=exportCSV;
$("showTextReport").onclick=showTextReport;
$("closeTextReport").onclick=()=>$("textReportDialog").close();
$("copyTextReport").onclick=copyTextReport;
$("addTop").onclick=$("mobileAdd").onclick=()=>openEntry();$("closeDialog").onclick=()=>$("entryDialog").close();$("entryForm").onsubmit=saveEntry;$("deleteEntry").onclick=removeEntry;document.querySelectorAll("[data-type]").forEach(b=>b.onclick=()=>chooseType(b.dataset.type));
$("refresh").onclick=()=>loadCloud(true);document.addEventListener("visibilitychange",()=>{if(!document.hidden&&user&&mode==="cloud"&&!busy)loadCloud(false)});window.addEventListener("online",()=>{if(user&&mode==="cloud"&&!busy)loadCloud(false)});
$("projectUrl").value=config.url||"";$("publicKey").value=config.key||"";
if(mode==="local")rows=read(localKey,[]);render();if(mode==="cloud")connect();
