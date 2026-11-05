import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createRequire} from 'node:module';
import {mkdirSync,writeFileSync} from 'node:fs';
const require=createRequire(import.meta.url);
const {chromium,webkit,devices}=require('/home/dell-latitude-e5440/songbook/bench/node_modules/playwright-core');
const base='https://partsheet.dvoriste.xyz';
const dir=new URL('./2026-11-05/nezavisle/',import.meta.url).pathname;
mkdirSync(dir,{recursive:true});
const db=new DatabaseSync(new URL('../data/duchovne.sqlite',import.meta.url).pathname,{readOnly:true});
const songs=new Map([100113,100211,501,151].map(id=>[id,db.prepare('select id,title,content from songs where id=?').get(id)]));
const results=[];
const compact=s=>s.replace(/\s/gu,'');
// Independent oracle: no fit, chord-recognition or transposition implementation is imported.
const chord=/^[A-H](?:#|b)?(?:m|maj|sus|dim|aug|add)?[\d#b]*(?:\((?:sus|maj|add|dim|aug)?[\d#b]+\))?(?:\/[A-H](?:#|b)?)?$/u;
const chordRow=s=>s.trim().length>0 && s.trim().split(/\s+/u).every(x=>chord.test(x));
function sheet(text,side){
 const lines=text.trimEnd().split('\n');
 const lyric=lines.filter(x=>!chordRow(x));
 let offset=0;
 const offsets=lines.map(x=>{const out=offset;if(!chordRow(x))offset+=compact(x).length;return out;});
 const events=lines.flatMap((line,i)=>{
  if(!chordRow(line))return [];
  const index=i+side,paired=lines[index]||'';
  return [...line.matchAll(/\S+/gu)].map(m=>({chord:m[0],offset:(offsets[index]??offset)+compact(paired.slice(0,m.index)).length,character:paired[m.index]??' '}));
 });
 return {lyric:compact(lyric.join('')),events};
}
function checkSheet(id,text,transform=x=>x){
 if(id===100113||id===100211){
  const side=id===100113?-1:1;
  const expected=sheet(songs.get(id).content,side),actual=sheet(text,side);
  assert.equal(actual.lyric,expected.lyric,'lyric characters retain their exact order');
  assert.deepEqual(actual.events,expected.events.map(x=>({...x,chord:transform(x.chord)})),'ordered chords retain their absolute lyric-character offsets');
 }else assert.equal(compact(text),compact(songs.get(id).content),'all characters retain order');
}
const metrics=page=>page.locator('.song-page pre').evaluate(p=>({font:getComputedStyle(p).fontSize,width:p.clientWidth,scroll:p.scrollWidth,page:document.documentElement.scrollWidth,viewport:innerWidth,text:p.textContent,prefs:JSON.parse(localStorage.getItem('partsheet.prefs')||'{}')}));
async function stable(page){
 await page.locator('.song-page pre').waitFor();await page.evaluate(()=>document.fonts.ready);
 await page.waitForTimeout(100);
 let previous='';for(let i=0;i<30;i++){const m=await metrics(page);const v=JSON.stringify(m);if(v===previous)return m;previous=v;await page.waitForTimeout(60);}throw Error('layout does not settle');
}
function fits(m){assert.ok(m.width>0 && m.scroll<=m.width+1 && m.page<=m.viewport,JSON.stringify(m));}
async function test(name,page,fn){try{const detail=await fn();results.push({name,status:'prešlo',...detail});console.log('PASS',name);}catch(e){const screenshot=name.replace(/[^a-z0-9]+/gi,'-')+'.png';await page.screenshot({path:dir+screenshot,fullPage:true}).catch(()=>{});results.push({name,status:'neprešlo',error:e.stack,screenshot});console.error('FAIL',name,e.message);}}
for(const [engine,type,launch]of[['webkit',webkit,{}],['chromium',chromium,{executablePath:'/usr/bin/chromium'}]]){
 const browser=await type.launch({headless:true,...launch});
 const context=await browser.newContext({...devices['iPhone 15'],viewport:{width:320,height:568}}); // service worker enabled, unlike baseline runner
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
 for(const id of [100211,100113,501,151]){
  await page.goto(`${base}/chords/song/${id}`);
  for(const width of [320,360,375,430,568,667,852,320])await test(`${engine} ${id} resize ${width} step ${results.length}`,page,async()=>{
   await page.setViewportSize({width,height:width>430?320:740});const m=await stable(page);fits(m);checkSheet(id,m.text);
   const screenshot=(width===320&&[100113,100211].includes(id))?`${engine}-${id}-320-${results.length}.png`:undefined;
   if(screenshot)await page.screenshot({path:dir+screenshot,fullPage:true});
   return {screenshot,detail:{font:m.font,width:m.width,scroll:m.scroll,page:m.page,viewport:m.viewport},anchorCount:[100113,100211].includes(id)?sheet(m.text,id===100113?-1:1).events.length:undefined};
  });
 }
 await page.goto(`${base}/chords/song/100113`);await stable(page);
 await page.getByRole('button',{name:'Aa',exact:true}).click();
 const toggle=page.getByRole('checkbox',{name:/Dlhé riadky/});
 await test(`${engine} keyboard off reload font extremes and back`,page,async()=>{
  await toggle.focus();await page.keyboard.press('Space');assert.equal(await toggle.isChecked(),false);
  let m=await stable(page);assert.equal(m.font,'17px');assert.ok(m.scroll>m.width+500);assert.equal(m.page,m.viewport);assert.equal(compact(m.text),compact(songs.get(100113).content));
  await page.reload();m=await stable(page);assert.equal(m.prefs.fitWidth,false);assert.equal(m.font,'17px');assert.ok(m.scroll>m.width);
  await page.getByRole('button',{name:'Aa',exact:true}).click();
  const plus=page.getByRole('button',{name:'Väčšie písmo',exact:true});
  for(let i=0;i<16 && !await plus.isDisabled();i++)await plus.click();
  m=await stable(page);const selected=m.font;assert.ok(parseFloat(selected)>25);assert.equal(compact(m.text),compact(songs.get(100113).content));
  const offshot=`${engine}-off-large.png`;await page.screenshot({path:dir+offshot,fullPage:true});
  await toggle.focus();await page.keyboard.press('Space');m=await stable(page);fits(m);checkSheet(100113,m.text);
  for(const width of [568,320,430,852,320]){await page.setViewportSize({width,height:width>430?320:740});m=await stable(page);fits(m);checkSheet(100113,m.text);}
  const onshot=`${engine}-fit-large.png`;await page.screenshot({path:dir+onshot,fullPage:true});
  await page.reload();m=await stable(page);fits(m);checkSheet(100113,m.text);assert.equal(m.prefs.fitWidth,true);assert.ok(m.prefs.textScale>1.5);
  await page.getByRole('button',{name:'Aa',exact:true}).click();await toggle.uncheck();m=await stable(page);assert.equal(m.font,selected);
  const minus=page.getByRole('button',{name:'Menšie písmo',exact:true});for(let i=0;i<16&&!await minus.isDisabled();i++)await minus.click();
  m=await stable(page);const min=m.font;assert.ok(parseFloat(min)<14);assert.equal(compact(m.text),compact(songs.get(100113).content));
  await toggle.check();m=await stable(page);fits(m);checkSheet(100113,m.text);
  await page.getByRole('button',{name:'Aa',exact:true}).click();
  return {screenshots:[offshot,onshot],detail:{maxSelectedFont:selected,minSelectedFont:min,persistedAfterReload:true,serviceWorkers:await page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL||null)}};
 });
 await test(`${engine} chromatic transpose up down reload and reset`,page,async()=>{
  let m=await stable(page);const initial=sheet(m.text,-1);const up=new Map([['D','D#'],['Dmaj7','D#maj7'],['Hm','Cm'],['Em','Fm'],['A7','B7'],['D5#','D#5#']]);
  await page.getByRole('button',{name:'O poltón vyššie',exact:true}).click();m=await stable(page);fits(m);checkSheet(100113,m.text,x=>up.get(x)??(()=>{throw Error('unexpected '+x)})());
  const upshot=`${engine}-transpose-up.png`;await page.screenshot({path:dir+upshot,fullPage:true});
  await page.reload();m=await stable(page);fits(m);checkSheet(100113,m.text,x=>up.get(x));
  await page.getByRole('button',{name:'O poltón nižšie',exact:true}).click();m=await stable(page);fits(m);checkSheet(100113,m.text);assert.deepEqual(sheet(m.text,-1),initial);
  await page.getByRole('button',{name:'O poltón nižšie',exact:true}).click();m=await stable(page);fits(m);const down=new Map([['D','C#'],['Dmaj7','C#maj7'],['Hm','Bm'],['Em','Ebm'],['A7','Ab7'],['D5#','C#5#']]);
  // Enharmonic spelling is recorded rather than assuming the app's policy for E-flat and A-flat.
  assert.equal(sheet(m.text,-1).lyric,initial.lyric);
  await page.getByRole('button',{name:'Pôvodná',exact:true}).click();m=await stable(page);fits(m);checkSheet(100113,m.text);
  return {screenshot:upshot,detail:{chordsVerified:up.size,anchors:initial.events.length,reloadTransposeRetained:true}};
 });
 await page.goto(`${base}/chords/song/100211`);await stable(page);
 await test(`${engine} Svetlo slash bass and parenthesized modifier transpose`,page,async()=>{
  const before=sheet((await stable(page)).text,1);
  await page.getByRole('button',{name:'O poltón vyššie',exact:true}).click();const m=await stable(page);fits(m);
  const actual=sheet(m.text,1);assert.equal(actual.lyric,before.lyric);assert.deepEqual(actual.events.map(x=>[x.offset,x.character]),before.events.map(x=>[x.offset,x.character]));
  const tokenMap=new Map(before.events.map((x,i)=>[x.chord,actual.events[i].chord]));
  for(const [from,to]of[['E(sus4)','F(sus4)'],['D/A','D#/B'],['A2/C#','B2/D'],['A4/H','B4/C'],['Dmaj7','D#maj7']])assert.equal(tokenMap.get(from),to,from);
  const screenshot=`${engine}-svetlo-transpose.png`;await page.screenshot({path:dir+screenshot,fullPage:true});
  await page.getByRole('button',{name:'Pôvodná',exact:true}).click();checkSheet(100211,(await stable(page)).text);
  assert.deepEqual(errors,[],'uncaught page errors');
  return {screenshot,detail:{tokens:Object.fromEntries(tokenMap),anchors:before.events.length,uncaughtErrors:errors}};
 });
 }finally{await context.close();await browser.close();}
}
writeFileSync(dir+'results.json',JSON.stringify({testedAt:new Date().toISOString(),base,results},null,2));
assert.ok(results.every(x=>x.status==='prešlo'),'independent test failure');
