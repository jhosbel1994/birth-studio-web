const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const cfg = require('../config/public-business.json');
const files = fs.readdirSync(root).filter(name => name.endsWith('.html'));
function read(name) { return fs.readFileSync(path.join(root,name),'utf8'); }
function walk(value, visit) {
  if (Array.isArray(value)) return value.forEach(v => walk(v,visit));
  if (value && typeof value === 'object') { visit(value); Object.values(value).forEach(v => walk(v,visit)); }
}
for (const file of files) test(file + ' — identidad, SEO local y contacto', () => {
  const html = read(file);
  const footer = html.match(/<footer\b[\s\S]*?<\/footer>/)[0];
  assert.ok(footer.includes(cfg.taxID) && footer.includes(cfg.legalName));
  assert.ok(footer.includes(cfg.instagramUrl) && footer.includes(cfg.instagramHandle));
  const title = html.match(/<title>(.*?)<\/title>/)[1];
  const desc = html.match(/<meta name="description" content="([^"]+)"/)[1];
  for (const value of [title,desc]) {
    assert.ok(value.includes(cfg.city) && value.includes(cfg.region));
  }
  const messages = [...html.matchAll(/href="(https:\/\/wa\.me\/[^"]+)"/g)];
  assert.ok(messages.length > 0);
  for (const [,href] of messages) {
    const u = new URL(href.replaceAll('&amp;','&'));
    assert.equal(u.pathname,'/' + cfg.whatsappDigits);
    assert.ok(u.searchParams.get('text')?.includes('bspublicidad.cl'));
  }
  assert.doesNotMatch(html, /href="\/?cotizador(?:\/|")/);
  assert.doesNotMatch(html, /Birth Studio Publicidad SpA|@bsd\.cl|@bsp\.cl|instagram\.com\/bsp\.cl/);
  let businesses=0;
  for (const [,json] of html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)) {
    walk(JSON.parse(json), value => {
      if (value['@type'] !== 'LocalBusiness') return;
      if (value['@id'] !== cfg.website+'#negocio') return;
      businesses++;
      assert.equal(value.taxID,cfg.taxID);
      assert.equal(value.legalName,cfg.legalName);
      assert.equal(value.telephone,'+'+cfg.whatsappDigits);
      assert.ok(value.sameAs.includes(cfg.instagramUrl));
      assert.equal(value.address.addressLocality,cfg.city);
      assert.equal(value.address.addressRegion,cfg.region);
    });
  }
  assert.ok(businesses>0);
});
test('portada — formulario opcional y fechas de la campaña',()=>{
  const s=read('index.html');
  const holiday=s.match(/<aside[^>]*id="saludo-navidad"[^>]*>/)[0];
  assert.ok(/\bhidden\b/.test(holiday));
  for (const [key,value] of Object.entries({'month':cfg.holiday.month,'start-day':cfg.holiday.startDay,'end-day':cfg.holiday.endDay,'timezone':cfg.holiday.timezone})) assert.ok(holiday.includes('data-'+key+'="'+value+'"'));
  assert.ok(s.includes('aria-describedby="v-medidas-ayuda"') && s.includes('aria-describedby="v-logo-ayuda"'));
  assert.match(s,/<select id="v-alcance" name="alcance">/);
  assert.match(s,/fd\.append\('Alcance del proyecto', val\('v-alcance'\)\)/);
  assert.match(s,/document\.querySelector\('footer'\)/);
});

const vm = require('node:vm');
const home = read('index.html');
const quoteCode = home.slice(home.indexOf('  // Formulario de visita →'),home.indexOf('  // Contador público de proyectos'));
function createQuoteHarness() {
  const elements = new Map(), requests=[], opened=[], tracked=[];
  function el(id) {
    if (!elements.has(id)) {
      const classes=new Set();
      elements.set(id,{id,value:'',hidden:false,disabled:false,required:false,files:[],dataset:{},classList:{
        add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k),toggle:(k,v)=>{if(v)classes.add(k);else classes.delete(k)}
      },addEventListener:(type,fn)=>{elements.get(id)[type]=fn},setAttribute(){},reportValidity(){return true},reset(){for(const e of elements.values())e.value='';}});
    }
    return elements.get(id);
  }
  let response='success';
  const ctx={
    document:{getElementById:el,readyState:'complete'},
    window:{location:{search:''},open:url=>opened.push(url),birthTrack:(event,service)=>tracked.push([event,service])},
    URLSearchParams, FormData, AbortController, setTimeout, clearTimeout,
    fetch:async (url,req)=>{if(url==="/api/web-mail"&&JSON.parse(req.body).action==="status")return {ok:true,json:async()=>({ready:false})};requests.push([url,req.body]);return {ok:response==='success',json:async()=>({success:response==='success'})}},
  };
  vm.runInNewContext(quoteCode,ctx);
  return {el,requests,opened,tracked,fail:()=>response='fail'};
}
const fill=(h,scope)=>{
  for(const [id,value] of Object.entries({'v-nombre':'Test local','v-fono':'+56912345678','v-email':'qa@example.com','v-tipo':'Letras Corpóreas 3D','v-comuna':'Talca','v-medidas':'2 m','v-alcance':scope,'v-notas':'Prueba sin envío al proveedor'})) h.el(id).value=value;
};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('formulario real JS — correo incluye alcance y archivo, preserva servicio y recolección de errores', async()=>{
  const h=createQuoteHarness();
  fill(h,'Proyecto corporativo / Sucursales');
  h.el('v-logo').files=[new File(['dummy'],'logo.png',{type:'image/png'})];
  h.el('visita-form').submit({preventDefault(){}});
  await tick();
  assert.equal(h.requests.length,1);
  const [url,fd]=h.requests[0];
  assert.equal(url,'https://api.web3forms.com/submit');
  assert.equal(fd.get('Tipo de proyecto'),'Letras Corpóreas 3D');
  assert.equal(fd.get('Alcance del proyecto'),'Proyecto corporativo / Sucursales');
  assert.equal(fd.get('attachment').name,'logo.png');
  assert.ok(h.tracked.some(e=>e[0]==='quote_email_success'&&e[1]==='Letras Corpóreas 3D'));
  // No actual Web3Forms/WhatsApp traffic. Test an unsuccessful response as well.
  h.fail(); fill(h,'Fachada comercial');
  h.el('visita-form').submit({preventDefault(){}}); await tick();
  assert.equal(h.el('v-alternativa').hidden,false);
  assert.ok(new URL(h.el('v-alternativa-wa').href).searchParams.get('text').includes('Tipo de proyecto: Fachada comercial'));
});
test('formulario real JS — WhatsApp con alcance y sin alcance, sin correo obligatorio',()=>{
  const h=createQuoteHarness();
  h.el('modo-wa').click();
  assert.equal(h.el('v-email').required,false);
  fill(h,'Fachada comercial');h.el('visita-form').submit({preventDefault(){}});
  const u=new URL(h.opened[0]);
  assert.equal(u.pathname,'/'+cfg.whatsappDigits);
  const msg=u.searchParams.get('text');
  assert.ok(msg.includes('bspublicidad.cl')&&msg.includes('Letras Corpóreas 3D')&&msg.includes('Tipo de proyecto: Fachada comercial'));
  fill(h,'');h.el('visita-form').submit({preventDefault(){}});
  assert.equal(h.requests.length,0);
  assert.doesNotMatch(new URL(h.opened[1]).searchParams.get('text'),/Tipo de proyecto:/);
});
test('banner — real JS, rango inclusivo y horario chileno, anual',()=>{
  const code=read('js/portada-proyectos.js');
  for(const [date,wanted] of [
    ['2027-12-15T02:59:00Z',false],['2027-12-15T03:00:00Z',true],
    ['2027-12-27T02:59:00Z',true],['2027-12-27T03:00:00Z',false],
    ['2027-01-05T15:00:00Z',false],['2026-12-26T15:00:00Z',true],
  ]){
    const el={hidden:true,dataset:{timezone:cfg.holiday.timezone,month:String(cfg.holiday.month),startDay:String(cfg.holiday.startDay),endDay:String(cfg.holiday.endDay)}};
    class FixedDate extends Date {constructor(){super(date)}}
    vm.runInNewContext(code,{document:{getElementById:id=>id==='saludo-navidad'?el:null,addEventListener(){}},window:{setInterval(){}},Intl,Date:FixedDate});
    assert.equal(!el.hidden,wanted,date);
  }
});
test('CTA flotante — lógica de protección del formulario, galería y footer',()=>{
  const code=home.slice(home.indexOf('  // Esfera flotante de WhatsApp:'),home.indexOf('  // Formulario de visita →'));
  const classes=new Set();
  const area=()=>({getBoundingClientRect:()=>({top:1000,bottom:1100})});
  const gallery=area(), form=area(), footer=area();
  const btn={classList:{toggle:(k,v)=>{if(v)classes.add(k);else classes.delete(k)},remove:k=>classes.delete(k)},addEventListener(){}};
  let onEntries;
  class IO {constructor(cb){onEntries=cb}observe(){}}
  vm.runInNewContext(code,{
    document:{getElementById:id=>({'whatsapp-float':btn,'galeria-portada':gallery,'visita-form':form}[id]),querySelector:()=>footer},
    window:{IntersectionObserver:IO,innerHeight:844},IntersectionObserver:IO,Set
  });
  assert.equal(classes.has('is-gallery-visible'),false);
  for(const target of [gallery,form,footer]){
    onEntries([{target,isIntersecting:true}]); assert.ok(classes.has('is-gallery-visible'));
    onEntries([{target,isIntersecting:false}]); assert.equal(classes.has('is-gallery-visible'),false);
  }
  assert.match(read('css/corporativo.css'),/@media\(max-width:1023px\)\{\s*\.corporate-home #whatsapp-float\.is-gallery-visible\{display:none!important\}/);
});
