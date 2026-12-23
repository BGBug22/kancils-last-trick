import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'uji.html'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const mainScript = scripts[scripts.length - 1];

class El {
  constructor(id) { this.id=id; this.textContent=''; this.innerHTML=''; this.style={}; this.disabled=false; this.onclick=null; this.listeners={}; }
  addEventListener(ev,fn){(this.listeners[ev]??=[]).push(fn);}
  click(){ if(this.disabled)return; this.onclick?.(); for(const fn of this.listeners.click??[])fn(); }
}
async function loadPage(search=''){
  const els={}; for(const id of ['status','panggil','putus','coba-lagi','lang-id','lang-en','judul','intro','catatan'])els[id]=new El(id);
  const calls=[]; const devices=[]; const connectParams=[];
  class FakeCall{constructor(){this.handlers={};}on(ev,fn){this.handlers[ev]=fn;}emit(ev,arg){this.handlers[ev]?.(arg);}disconnect(){this.emit('disconnect');}}
  class FakeDevice{constructor(){this.handlers={};this.destroyed=false;devices.push(this);}on(ev,fn){this.handlers[ev]=fn;}emit(ev,arg){this.handlers[ev]?.(arg);}async register(){}async connect(opts){connectParams.push(opts.params.lang);const c=new FakeCall();calls.push(c);return c;}destroy(){this.destroyed=true;}updateToken(){}}
  const sandbox={console,URLSearchParams,setTimeout,clearTimeout,location:{pathname:'/uji/test-token',search},document:{getElementById:id=>els[id]??=new El(id),documentElement:{lang:'',dataset:{},style:{setProperty(){}}},write(){}},fetch:async url=>url==='/health'?{ok:true,json:async()=>({ok:true})}:{ok:true,json:async()=>({token:'fake'})},localStorage:{getItem:()=>null,setItem:()=>{}},crypto:{getRandomValues:a=>a.fill(7)},Twilio:{Device:FakeDevice}};
  vm.createContext(sandbox); vm.runInContext(mainScript,sandbox);
  const flush=async()=>{for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));};
  await flush(); return {els,calls,devices,connectParams,flush};
}
function assertRecovered(p){
  assert.equal(p.els.panggil.disabled,false,'Call re-enabled');
  assert.equal(p.els['lang-id'].disabled,false,'Indonesia re-enabled');
  assert.equal(p.els['lang-en'].disabled,false,'English re-enabled');
  assert.equal(p.els.putus.style.display,'none','Hang up hidden');
}
test('call recovery: call error without disconnect re-enables page and destroys device',async()=>{
  const p=await loadPage(); p.els.panggil.click(); await p.flush();
  p.calls[0].emit('accept'); assert.equal(p.els.putus.style.display,'inline-block');
  p.calls[0].emit('error',new Error('media failed')); await p.flush();
  assertRecovered(p); assert.equal(p.devices[0].destroyed,true);
  p.els.panggil.click(); await p.flush(); assert.deepEqual(p.connectParams,['en','en']);
});
test('call recovery: device error without disconnect re-enables page',async()=>{
  const p=await loadPage(); p.els.panggil.click(); await p.flush();
  p.devices[0].emit('error',new Error('signaling failed')); await p.flush();
  assertRecovered(p); assert.equal(p.devices[0].destroyed,true);
});
test('call recovery: microphone denied shows localized guidance (en and id)',async()=>{
  for(const [search,pattern] of [['',/microphone/i],['?lang=id',/mikrofon/i]]){
    const p=await loadPage(search); p.els.panggil.click(); await p.flush();
    const e=new Error('Permission denied'); e.code=31401; e.name='PermissionDeniedError';
    p.calls[0].emit('error',e); await p.flush();
    assert.match(p.els.status.textContent,pattern); assertRecovered(p);
  }
});
test('call recovery: error then late disconnect does not break a new call',async()=>{
  const p=await loadPage(); p.els.panggil.click(); await p.flush();
  const old=p.calls[0]; old.emit('error',new Error('boom')); await p.flush();
  p.els.panggil.click(); await p.flush(); assert.equal(p.calls.length,2);
  p.calls[1].emit('accept'); old.emit('disconnect'); await p.flush();
  assert.equal(p.els.panggil.disabled,true,'new call still owns page');
  assert.equal(p.els.putus.style.display,'inline-block');
  assert.equal(p.devices[1].destroyed,false);
  p.calls[1].emit('disconnect'); await p.flush(); assertRecovered(p);
});
