import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Gli stessi script classici della WebView, senza DOM, archivi o servizi.
const script=name=>readFileSync(new URL('./android/'+name+'.js',import.meta.url),'utf8');
const {Categories:C,Manual:M}=runInNewContext('Object.hasOwn=undefined;\n'+script('manual')+'\n'+
  script('subicons')+'\n'+script('categories')+'\n;({Categories,Manual})');
const reload=data=>JSON.parse(JSON.stringify(data));
const tx=Object.freeze({localId:'esempio-1',currency:'EUR',cents:-420,title:'Caffè Roma'});
const pick=(data,row=tx,id='bcc')=>{
  const c=C.get(data,id,row);
  return [c.id,c.sub,c.source];
};

test('Catalogo italiano con ID distinti e descrizioni prudenti per entrate e uscite',()=>{
  assert.equal(new Set(C.list.map(c=>c.id)).size,C.list.length);
  for(const c of C.list) {
    assert.ok(c.icon && c.name && Array.isArray(c.subs));
    assert.match(c.color,/^#[0-9a-f]{6}$/i);
    assert.equal(new Set(c.subs).size,c.subs.length);
  }
  for(const [title,id,sub] of [
    ['POS CONAD 034 Roma','groceries','Supermercato'],
    ['Caffè Roma','food','Caffetteria'],
    ['Just Eat Italia','food','Consegne a domicilio'],
    ['Bonifico affitto appartamento','home','Affitto'],
    ['Farmacia San Giorgio','health','Farmacia'],
    ['Rifornimento Q8','transport','Carburante'],
    ['Trenitalia web','transport','Treni e mezzi pubblici'],
    ['Amazon Prime','leisure','Abbonamenti digitali'],
    ['Enel Energia S.p.A.','bills','Luce e gas']
  ]) assert.deepEqual(pick({}, {title,cents:-1}),[id,sub,'auto']);
  for(const title of ['Barcellona','Pagamento POS','Bonifico','Giroconto','Satispay',''])
    assert.deepEqual(pick({}, {title,cents:-1,transfer:'possible'}),['other','','none']);
  assert.deepEqual(pick({}, {...tx,cents:420}),['income','','auto']);
  assert.deepEqual(pick({}, {title:'Bonifico stipendio',cents:100}),['income','Stipendio','auto']);
  assert.deepEqual(pick({}, {title:'Rimborso Amazon',cents:100}),['income','Rimborsi','auto']);
});

test('Scelta per ID stabile, regola per nome e verso su più conti, annullamenti indipendenti',()=>{
  const empty=Object.freeze({extra:'conservato'});
  const second={...tx,localId:'esempio-2',title:' CAFFE   ROMA! '};
  const assigned=C.assign(empty,'bcc',tx,'family','Regali',true);
  assert.deepEqual(empty,{extra:'conservato'});
  assert.equal(assigned.extra,'conservato');
  const data=reload(assigned);
  C.validate(data.categories,[]);
  assert.equal(C.hasRule(data,second),true);
  assert.deepEqual(pick(data,{...tx,title:'Titolo corretto'}),['family','Regali','manual']);
  assert.deepEqual(pick(data,second,'tasca'),['family','Regali','rule']);
  assert.deepEqual(pick(data,tx,'tr'),['family','Regali','rule']);
  assert.deepEqual(pick(data,{...second,cents:100}),['income','','auto']);
  assert.deepEqual(pick(data,{...second,title:'Caffè Roma 2'}),['food','Caffetteria','auto']);
  const edited=C.assign(data,'bcc',second,'other','',false);
  assert.deepEqual(pick(edited,second),['other','','manual']);
  const reset=C.assign(edited,'bcc',second,null,'',false);
  assert.deepEqual(pick(reset,second),['family','Regali','rule']);
  const removed=C.assign(reset,'bcc',tx,null,'',true);
  assert.equal(C.hasRule(removed,second),false);
  assert.deepEqual(pick(removed),['food','Caffetteria','auto']);
  assert.deepEqual(pick(data),['family','Regali','manual']);
});

test('Riapertura con Manual, modifica del portafoglio, eliminazione e cambio di tipo',()=>{
  const entry={wallet:'cash',title:'Caffè Roma',kind:'out',cents:420,date:'2026-03-30'};
  let data=M.save(M.empty(),entry);
  const row=M.accounts(data)[1].transactions[0];
  data=C.assign(data,'cash',row,'shopping','Abbigliamento',true);
  data=reload(M.setOpening(data,'cash',500));
  data=M.save(data,{...entry,wallet:'satispay'});
  C.validate(data.categories,data.entries);
  const [sat,cash]=M.accounts(data);
  assert.deepEqual(pick(data,cash.transactions[0],'cash'),['shopping','Abbigliamento','manual']);
  assert.deepEqual(pick(data,sat.transactions[0],'satispay'),['shopping','Abbigliamento','rule']);
  const moved=M.save(data,{...entry,id:row.manualId,wallet:'satispay',title:'Nuovo nome'});
  assert.deepEqual(pick(moved,{...row,title:'Nuovo nome'},'satispay'),['shopping','Abbigliamento','manual']);
  for(const changed of [M.remove(data,row.manualId),M.save(data,{...entry,id:row.manualId,kind:'in'}),
      M.save(data,{...entry,id:row.manualId,kind:'transfer'})]) {
    C.validate(changed.categories,changed.entries);
    assert.equal(changed.categories.items['m:'+row.manualId],undefined);
    assert.equal(C.hasRule(changed,row),true);
    assert.equal(pick(data,row,'cash')[2],'manual');
  }
});

test('Nessuna regola sui titoli generici o sui giroconti, nessun metadato privato salvato',()=>{
  for (const title of ['Uscita','Entrata','Addebito','Pagamento POS','Bonifico [IBAN]','']) {
    const row={...tx,title};
    assert.equal(C.canRemember(row),false);
    assert.equal(C.hasRule(C.assign({},'bcc',row,'health','',true),row),false);
  }
  const row={...tx,uid:'uid-segreto',description:'campo-privato',partyIban:'conto-segreto'};
  const assigned=C.assign({},'bcc',row,'other','',true);
  assert.doesNotMatch(JSON.stringify(assigned),/segreto|privato|uid|partyIban|description|cents/);
  for(const cents of [-420,420]) {
    const matched={...tx,cents,transfer:'matched'};
    assert.deepEqual(pick(assigned,matched),['transfer','','auto']);
    assert.equal(C.canRemember(matched),false);
    assert.throws(()=>C.assign(assigned,'bcc',matched,'other'));
  }
  assert.throws(()=>C.assign({},'bcc',tx,'transfer'));
  assert.throws(()=>C.assign({},'bcc',{...tx,localId:undefined},'other'));
  assert.throws(()=>C.assign({},'bcc',tx,'health','Caffetteria'));
});

test('Validazione della memoria precedente, ID manuali e regole non attendibili',()=>{
  C.validate(undefined);
  const v={id:'food',sub:'Caffetteria'};
  const saved={items:{'m:1':v},rules:{'out:caffe roma':v}};
  C.validate(saved,[{id:1,kind:'out'}]);
  assert.throws(()=>C.validate(saved,[]));
  assert.throws(()=>C.validate(saved,[{id:1,kind:'transfer'}]));
  for(const invalid of [null,{},[],{...saved,items:[]},{...saved,rules:new Date()},
      {...saved,items:{'m:0':v}},{...saved,items:{'b:bcc:':v}},
      {...saved,items:{'m:1':{...v,id:'transfer'}}},{...saved,rules:{'in:bonifico':v}},
      {...saved,rules:{'out:caffe roma':{...v,sub:'inesistente'}}},
      {...saved,rules:{'out:caffe roma':{...v,account:'extra'}}},
      {...saved,rules:JSON.parse('{"__proto__":{}}')}]) assert.throws(()=>C.validate(invalid));
});

test('Rinomina retroattiva senza migrare gli ID legacy di scelte, regole e categorie automatiche',()=>{
  const legacy=C.assign(M.empty(),'bcc',tx,'food','Caffetteria',true);
  const old=reload(legacy);
  let data=C.rename(legacy,'food','Pasti fuori casa');
  data=reload(C.rename(data,'food','Colazioni','Caffetteria'));
  C.validate(data.categories,data.entries);
  assert.deepEqual(reload(legacy),old);
  assert.deepEqual(data.categories.items,old.categories.items);
  assert.deepEqual(data.categories.rules,old.categories.rules);
  for (const [row,source] of [[tx,'manual'],[{...tx,localId:'esempio-2'},'rule'],
    [{...tx,localId:'esempio-3',title:'Bar Milano'},'auto']]) {
    const c=C.get(data,'bcc',row);
    assert.deepEqual([c.id,c.name,c.subId,c.sub,c.source],['food','Pasti fuori casa','Caffetteria','Colazioni',source]);
  }
  assert.equal(C.validChoice(data,'food','Caffetteria'),true);
  assert.equal(C.validChoice(data,'food','Colazioni'),false);
  assert.equal(C.get(legacy,'bcc',tx).sub,'Caffetteria');
});

test('Voci personali archiviate, recuperate e modificate senza riuso degli ID',()=>{
  let data=C.create(M.empty(),'  Musica   e concerti  ');
  data=C.create(data,'Vinili','c1');
  data=C.assign(data,'bcc',tx,'c1','s1',true);
  const before=reload(data);
  data=C.archive(data,'c1',true,'s1');
  assert.equal(C.listFor(data).find(c=>c.id==='c1').options.length,0);
  assert.equal(C.resolve(data,'c1','s1').subArchived,true);
  assert.throws(()=>C.assign(data,'tr',tx,'c1','s1'));
  data=reload(C.archive(data,'c1',true));
  C.validate(data.categories,data.entries);
  assert.equal(C.validChoice(data,'c1','s1'),true);
  assert.equal(C.validChoice(data,'transfer',''),false);
  assert.equal(C.listFor(data).some(c=>c.id==='c1'),false);
  assert.equal(C.listFor(data,true).find(c=>c.id==='c1').name,'Musica e concerti');
  assert.deepEqual(pick(data),['c1','Vinili','manual']);
  assert.deepEqual(pick(data,tx,'tr'),['c1','Vinili','rule']);
  assert.throws(()=>C.assign(data,'tr',tx,'c1'));
  assert.throws(()=>C.create(data,'Dischi','c1'));
  assert.throws(()=>C.create(data,'Musica e CONCERTI'));
  data=C.create(data,'Teatro');
  assert.equal(C.resolve(data,'c2').name,'Teatro');
  data=C.archive(data,'c1',false);
  data=C.create(data,'Dischi','c1');
  data=C.archive(data,'c1',false,'s1');
  data=C.rename(data,'c1','Vinili rari','s1');
  assert.equal(C.resolve(data,'c1','s2').sub,'Dischi');
  assert.deepEqual(pick(data),['c1','Vinili rari','manual']);
  assert.deepEqual(pick(before),['c1','Vinili','manual']);
  const next=reload(C.assign(data,'bcc',tx,null,'',true));
  C.validate(next.categories,next.entries);
  assert.equal(C.resolve(next,'c1','s1').sub,'Vinili rari');
  assert.deepEqual(pick(next),['food','Caffetteria','auto']);
});

test('Terzo livello per ID, ordinato sotto la madre anche dopo rinomina e riapertura',()=>{
  const accent={icon:'travel',color:'#0050B5'};
  let data=C.create({},'Musica');
  data=C.create(data,'Spettacoli','c1');
  data=C.create(data,'Collezione','c1');
  data=C.create(data,'Festival','c1',accent,'s1');
  data=C.create(data,'Festival','c1',null,'s2');
  data=C.create(data,'Concerti','c1',null,'s1');
  const options=C.resolve(data,'c1').options;
  assert.deepEqual(reload(options.map(o=>o.id)),['s1','s3','s5','s2','s4']);
  assert.deepEqual(reload(options[1]),{id:'s3',name:'Spettacoli › Festival',leaf:'Festival',
    under:'s1',archived:false,ownArchived:false,...accent});
  assert.equal(C.resolve(data,'c1','s1').under,undefined);
  assert.throws(()=>C.create(data,'FESTIVÀL','c1',null,'s1'),/in uso/);
  assert.throws(()=>C.create(data,'Collezione › Festival','c1'),/in uso/);
  assert.throws(()=>C.create(data,'Altro','c1',null,'s3'));
  data=C.assign(data,'bcc',tx,'c1','s3',true);
  data=C.rename(data,'c1','Dal vivo','s1');
  data=C.rename(data,'c1','Estate','s3');
  data=reload(C.rename(data,'c1','Musica e teatro'));
  C.validate(data.categories,[]);
  assert.equal(data.categories.catalog.find(r=>r.id==='s3').name,'Estate');
  assert.deepEqual(reload(C.style(data,'c1','s3')),accent);
  for (const id of ['bcc','tr']) {
    const result=C.get(data,id,tx);
    assert.deepEqual([result.name,result.sub,result.subId,result.under],
      ['Musica e teatro','Dal vivo › Estate','s3','s1']);
  }
  assert.equal(C.resolve(data,'c1','s4').sub,'Collezione › Festival');
  assert.equal(C.resolve(data,'c1','s5').sub,'Dal vivo › Concerti');
  assert.equal(options[1].name,'Spettacoli › Festival');
});

test('Archiviazione della madre ereditata e reversibile senza perdere lo stato proprio dei figli',()=>{
  let data=C.create({},'Colazione','food',null,'Caffetteria');
  data=C.create(data,'Merenda','food',null,'Caffetteria');
  data=C.assign(data,'bcc',tx,'food','s1',true);
  data=C.archive(data,'food',true,'s2');
  data=C.archive(data,'food',true,'Caffetteria');
  const active=d=>C.listFor(d).find(c=>c.id==='food').options.filter(o=>o.under);
  assert.equal(active(data).length,0);
  assert.equal(C.validChoice(data,'food','s1'),true);
  assert.equal(C.resolve(data,'food','s1').subArchived,true);
  assert.equal(C.resolve(data,'food').options.find(o=>o.id==='s1').ownArchived,false);
  assert.throws(()=>C.assign(data,'tr',tx,'food','s1'));
  assert.throws(()=>C.create(data,'Nuova','food',null,'Caffetteria'));
  data=C.rename(data,'food','Mattina','s1');
  data=C.setStyle(data,'food',{icon:'food',color:'#803F9C'},'s1');
  data=reload(C.archive(data,'food',true));
  C.validate(data.categories,[]);
  assert.deepEqual(pick(data),['food','Caffetteria › Mattina','manual']);
  assert.throws(()=>C.create(data,'Nuova','food',null,'Pizzeria'));
  data=C.archive(data,'food',false);
  assert.equal(active(data).length,0);
  data=C.archive(data,'food',false,'Caffetteria');
  assert.deepEqual(reload(active(data).map(o=>o.id)),['s1']);
  assert.equal(C.resolve(data,'food','s2').subArchived,true);
  data=C.rename(data,'food','Bar','Caffetteria');
  assert.deepEqual(pick(data,tx,'tr'),['food','Bar › Mattina','rule']);
  assert.equal(C.resolve(data,'food','s1').under,'Caffetteria');
  assert.equal(C.resolve(data,'food','s1').subStyle.color,'#803F9C');
});

test('Sottovoci nel backup indipendenti dall’ordine, senza orfani, cicli o chiavi spurie',()=>{
  const mother={id:'s1',parent:'food',name:'Madre',archived:false};
  const child={...mother,id:'s2',under:'s1',name:'Figlia'};
  const validate=catalog=>C.validate({items:{},rules:{},catalog});
  assert.doesNotThrow(()=>validate([child,mother]));
  for (const under of ['',null,false,1,{},'s2','s3','Supermercato','__proto__'])
    assert.throws(()=>validate([mother,{...child,under}]));
  for (const rows of [[child],[mother,{...child,parent:'home'}],[mother,{...child,id:'Pizzeria'}],
    [{...mother,under:'s2'},child],[mother,child,{...child,id:'s3',name:'Livello 4',under:'s2'}],
    [mother,{...child,leaf:'falsa'}],[mother,{...child,under:'s1',archived:0}],
    [mother,{...child,parent:'',id:'c1'}],[mother,{id:'s2',parent:'food',to:'s1',under:'s1'}],
    [{parent:'food',id:'s1',to:'Pizzeria'},child]]) assert.throws(()=>validate(rows));
});

test('Unire e promuovere le sottovoci mantiene ID di quote, regole, storico e analisi',()=>{
  const accent={icon:'tax',color:'#123ABC'};
  let data=C.create({},'Dolci','food',accent,'Caffetteria');
  data=C.create(data,'Pranzi','food');
  data=C.create(data,'Gelati','food',null,'s2');
  data=C.assign(data,'bcc',tx,'food','s1',true);
  const a={id:'food',sub:'s1'}, b={id:'food',sub:'Caffetteria'};
  data.splits=[{parts:[{...a,cents:120},{...b,cents:300}]}];
  data.analysis=[{filters:{category:'food',sub:'s1'}},{filters:{category:'food',sub:'Caffetteria'}}];
  const before=reload(data);
  for (const to of ['s1','s3']) assert.throws(()=>C.merge(data,'food',to,'Caffetteria'),/secondo livello/);
  const duplicate=C.create(data,'Dolci','food',null,'s2');
  assert.throws(()=>C.merge(duplicate,'food','s2','Caffetteria'),/in uso/);
  assert.throws(()=>C.merge(C.create(data,'Dolci','food'),'food','','Caffetteria'),/in uso/);
  const moved=reload(C.merge(data,'food','s2','Caffetteria'));
  C.validate(moved.categories);
  assert.deepEqual(reload(data),before);
  assert.deepEqual(pick(moved),['food','Pranzi › Dolci','manual']);
  assert.deepEqual(pick(moved,tx,'tr'),['food','Pranzi › Dolci','rule']);
  assert.deepEqual(pick(moved,{title:'Bar Firenze',cents:-100}),['food','Pranzi','auto']);
  assert.deepEqual(moved.splits[0].parts.map(p=>p.sub),['s1','s2']);
  assert.deepEqual(moved.analysis.map(p=>p.filters.sub),['s1','s2']);
  assert.deepEqual(reload(C.style(moved,'food','s1')),accent);
  const promoted=reload(C.merge(moved,'food','','s2'));
  C.validate(promoted.categories);
  assert.equal(C.resolve(promoted,'food','s1').under,undefined);
  assert.deepEqual(pick(promoted),['food','Dolci','manual']);
  assert.deepEqual(reload(C.style(promoted,'food','s1')),accent);
  const merged=reload(C.merge(moved,'food','s3','s1'));
  assert.deepEqual(pick(merged),['food','Pranzi › Gelati','manual']);
  assert.deepEqual(merged.analysis[0].filters,{category:'food',sub:'s3'});
  assert.equal(merged.splits[0].parts[0].sub,'s3');
  const added=C.create(merged,'Dolci','food',null,'s2');
  assert.equal(C.resolve(added,'food','s4').under,'s2');
  const flat=reload(C.merge(added,'food','other'));
  C.validate(flat.categories);
  assert.deepEqual(pick(flat),['other','','manual']);
  assert.equal(flat.categories.catalog.some(r=>r.under),false);
});

test('Nomi unici per livello, ID riservati e archivi danneggiati',()=>{
  const data=C.create({},'Laboratorio');
  const sub=C.create(data,'Materiali','c1');
  assert.doesNotThrow(()=>C.create(sub,'Materiali','home'));
  for (const duplicate of ['LABORATORIO','Laboratòrio',' Laboratorio  ','Totale spese','Giroconti'])
    assert.throws(()=>C.create(data,duplicate));
  for (const name of ['', '  ', 'a'.repeat(49),'!!','ok\u202e']) assert.throws(()=>C.create({},name));
  assert.throws(()=>C.rename(sub,'c1','Casa'));
  assert.throws(()=>C.create(sub,'Materiali','c1'));
  assert.throws(()=>C.create(sub,'Test','transfer'));
  assert.throws(()=>C.archive(sub,'transfer',true));
  assert.throws(()=>C.rename(sub,'c1','Nuova','s9'));
  const [parent,child]=sub.categories.catalog;
  for (const catalog of [null,{},[child],[parent,parent],[parent,{...child,parent:'transfer'}],
    [{...parent,id:'all'}],[{...parent,id:'__proto__'}],[{...parent,archived:1}],
    [{...parent,name:'Casa'}],[{...parent,extra:'x'}],[parent,{...child,id:'x1'}]]) {
    assert.throws(()=>C.validate({items:{},rules:{},catalog}));
  }
});

test('Unire sottocategorie conserva anche le regole automatiche, fino al riassorbimento nella madre',()=>{
  let original=C.assign(M.empty(),'bcc',tx,'food','Caffetteria',true);
  original=C.create(original,'Dolci','food');
  const moved=reload(C.merge(original,'food','s1','Caffetteria'));
  C.validate(moved.categories,[]);
  assert.equal(C.validChoice(moved,'food','Caffetteria'),false);
  assert.deepEqual(pick(moved),['food','Dolci','manual']);
  assert.deepEqual(pick(moved,tx,'tr'),['food','Dolci','rule']);
  assert.deepEqual(pick(moved,{title:'Bar Firenze',cents:-100}),['food','Dolci','auto']);
  const plain=C.merge(moved,'food','','s1');
  assert.deepEqual(pick(plain,{title:'Bar Firenze',cents:-100}),['food','','auto']);
  assert.deepEqual(pick(plain),['food','','manual']);
  assert.doesNotMatch(JSON.stringify(plain),/Dolci/);
  const added=C.create(plain,'Dolci','food');
  assert.equal(C.resolve(added,'food','s2').sub,'Dolci');
  assert.equal(C.validChoice(added,'food','s1'),false);
  assert.deepEqual(pick(original),['food','Caffetteria','manual']);
});

test('Eliminazione con destinazione attiva e riferimenti senza cicli nei backup',()=>{
  const data=C.create({},'Musica');
  const moved=C.merge(C.merge(data,'food','c1'),'c1','other');
  C.validate(reload(moved.categories));
  assert.equal(C.listFor(moved,true).some(c=>c.id==='food' || c.id==='c1'),false);
  assert.deepEqual(pick(moved),['other','','auto']);
  assert.equal(C.resolve(C.create(moved,'Musica'),'c2').name,'Musica');
  for (const to of ['food','transfer','mancante','']) assert.throws(()=>C.merge(data,'food',to));
  assert.throws(()=>C.merge(C.archive(data,'c1',true),'food','c1'));
  assert.throws(()=>C.merge(data,'food','Caffetteria','Caffetteria'));
  assert.throws(()=>C.merge(data,'food','Supermercato','Caffetteria'));
  assert.throws(()=>C.merge(data,'transfer','food'));
  const gone={parent:'',id:'food',to:'home'};
  for (const catalog of [[gone,{parent:'',id:'home',to:'food'}],[{...gone,to:'food'}],
    [{...gone,to:'transfer'}],[{...gone,to:'c5'}],[{...gone,parent:'home',id:'Mutuo',to:'Mutuo'}],
    [gone,{...gone,parent:'food',id:'Caffetteria',to:''}]])
    assert.throws(()=>C.validate({items:{},rules:{},catalog}));
});

test('Fusione con quote, contropartite e budget reali del motore. Conflitto mensile senza scritture',()=>{
  const {Categories:C,Transfers:T,Splits:S,Budgets:B}=runInNewContext(
    ['manual','subicons','categories','transfers','splits','stats','budgets'].map(script).join('\n')+
    '\n;({Categories,Transfers,Splits,Budgets})');
  const ym='2025-03', date=ym+'-19', purchase={...tx,date,cents:-500};
  const peer={...purchase,cents:100,localId:'pari'};
  const raw=[{id:'bcc',transactions:[purchase]},{id:'tr',transactions:[peer]}];
  let data=C.create(M.empty(),'Pranzi');
  data=C.assign(data,'bcc',purchase,'food','Caffetteria',true);
  data=B.set(data,ym,'food',500);
  data=B.set(data,'2025-04','c1',600);
  data=S.set(data,raw,'bcc',purchase,[{cents:400,id:'food',sub:'Caffetteria'},
    {cents:100,peer:T.rows.ref('tr',peer)}]);
  const conflict=B.set(data,ym,'c1',50), old=reload(conflict);
  assert.throws(()=>C.merge(conflict,'food','c1'),/stesso mese/);
  assert.throws(()=>C.merge(data,'food','income'),/spesa/);
  assert.deepEqual(reload(conflict),old);
  const next=reload(C.merge(data,'food','c1'));
  C.validate(next.categories,next.entries);
  B.validate(next.budgets,next);
  S.validate(next.splits,next.entries,next.links,next);
  assert.deepEqual(next.splits[0].parts[0],{cents:400,id:'c1',sub:''});
  assert.deepEqual(next.splits[0].parts[1],reload(data.splits[0].parts[1]));
  assert.deepEqual(next.budgets,{[ym]:{c1:500},'2025-04':{c1:600}});
  assert.equal(B.rows(next,S.apply(next,raw),ym)[0].spent,400);
  assert.equal(C.get(next,'bcc',purchase).id,'c1');
  assert.equal(C.get(next,'tr',{...purchase,localId:'nuovo'}).id,'c1');
  assert.equal(C.get(next,'bcc',{title:'Bar Torino',cents:-50}).id,'c1');
});

test('Aspetto persistente per ID su categorie e sottocategorie, senza modificare regole o totali',()=>{
  const base={icon:'family',color:'#803F9C'}, sub={icon:'home',color:'#99550a'};
  let data=C.create(M.empty(),'Feste','',base);
  data=C.create(data,'Compleanni','c1',sub);
  data=C.assign(data,'bcc',tx,'c1','s1',true);
  const old=reload(data);
  data=C.rename(C.rename(data,'c1','Ricorrenze'),'c1','Regali','s1');
  data=reload(C.archive(C.archive(data,'c1',true,'s1'),'c1',true));
  C.validate(data.categories,data.entries);
  assert.deepEqual(reload(C.style(data,'c1')),base);
  assert.deepEqual(reload(C.style(data,'c1','s1')),sub);
  assert.deepEqual(data.categories.items,old.categories.items);
  assert.deepEqual(data.categories.rules,old.categories.rules);
  for (const id of ['bcc','tr']) {
    const c=C.get(data,id,tx);
    assert.equal(c.icon,base.icon);
    assert.equal(c.color,base.color);
    assert.equal(c.sub,'Regali');
    assert.deepEqual(reload(c.subStyle),sub);
  }
  const clean=C.setStyle(data,'c1',null,'s1');
  assert.equal(C.get(clean,'bcc',tx).subStyle,undefined);
  assert.deepEqual(reload(C.style(clean,'c1','s1')),{icon:'sub',color:base.color});
  assert.deepEqual(reload(C.style(data,'c1','s1')),sub);
  const removed=C.merge(data,'c1','food');
  assert.deepEqual(reload(C.style(removed,'food')),reload(C.style({},'food')));
  assert.equal(C.get(removed,'bcc',tx).subStyle,undefined);
});

test('Gli stili storici restano impliciti, SVG arbitrari e colori non esadecimali esclusi',()=>{
  const legacy=C.rename({},'food','Pasti');
  const styled=C.setStyle(legacy,'food',{icon:'shopping',color:'#131313'});
  const data=C.setStyle(styled,'food',{icon:'travel',color:'#FFFFFF'},'Caffetteria');
  assert.equal(C.get(data,'bcc',tx).subStyle.icon,'travel');
  assert.equal(C.get(legacy,'bcc',tx).icon,'food');
  assert.deepEqual(reload(C.setStyle(styled,'food',null)),reload(legacy));
  for (const value of [{icon:'<path/>',color:'#112233'},{icon:'other',color:'url(a)'},{icon:'food'},
    {icon:'sub',color:'#abcd'},{icon:'__proto__',color:'#112233'}]) {
    assert.throws(()=>C.setStyle(data,'food',value));
    assert.throws(()=>C.create({},'Nuova','',value));
    const broken=reload(legacy.categories);
    Object.assign(broken.catalog[0],value);
    assert.throws(()=>C.validate(broken,[]));
  }
  assert.throws(()=>C.setStyle(data,'transfer',{icon:'custom',color:'#123456'}));
});

test('Icone SVG del catalogo, compatibilità storica e ID invarianti',()=>{
  const node=tag=>({
    tag,children:[],attr:{},style:{setProperty(k,v){this[k]=v;}},
    setAttribute(k,v){this.attr[k]=v;},append(...nodes){this.children.push(...nodes);}
  });
  const render=runInNewContext(script('subicons')+'\n'+script('catalog')+'\n;categoryIcon',{el:node,svgNode:node});
  function path(c,child=false) {
    const chip=render(c,child), [svg]=chip.children;
    assert.equal(chip.attr['aria-hidden'],'true');
    assert.match(chip.style['--category'],/^#[\da-f]{6}$/i);
    assert.equal(svg.tag,'svg');
    assert.equal(svg.attr.viewBox,'0 0 24 24');
    assert.equal(svg.children[0].tag,'path');
    const d=svg.children[0].attr.d;
    assert.match(d,/^[Mm][MmAaCcHhLlQqSsVvZz0-9., -]+$/);
    return d;
  }
  assert.equal(new Set(C.list.map(c=>path(c))).size,C.list.length);
  for(const c of C.list)assert.equal(c.icon,c.id);
  const old=C.resolve({},'food','Caffetteria');
  assert.equal(path({...old,icon:'☕'}),path(old));
  let data=C.create({},'🎨 Atelier');
  data=C.create(data,'Colori','c1');
  const custom=C.resolve(data,'c1','s1');
  assert.equal(custom.icon,'custom');
  assert.notEqual(path(custom),path(old));
  assert.notEqual(path(custom,true),path(custom));
  data=reload(C.archive(C.rename(data,'c1','Arte'),'c1',true));
  C.validate(data.categories,[]);
  assert.equal(path(C.resolve(data,'c1','s1')),path(custom));
  assert.equal(path({id:'sconosciuta',icon:'<path/>',color:'url(x)'}),path(C.resolve({},'other')));
  data=C.setStyle(data,'c1',{icon:'education',color:'#1B1B1B'});
  data=C.setStyle(data,'c1',{icon:'home',color:'#FFFFFF'},'s1');
  const entry=C.resolve(data,'c1','s1'), parent=C.resolve(data,'c1');
  assert.equal(path(parent),path(C.resolve({},'education')));
  assert.equal(path(entry),path(C.resolve({},'home')));
  assert.equal(path(parent,parent.options[0]),path(entry));
  assert.equal(render(entry).style['--category'],'#FFFFFF');
  assert.equal(render(entry).attr['data-bright'],'');
});

test('Copia catalogo a tre livelli una volta sola e conserva ID, stili personali, budget e assegnazioni',()=>{
  let original=C.assign(M.empty(),'bcc',tx,'food','Ristorante',true);
  original=C.create(original,'Mostre','');
  original=C.setStyle(original,'c1',{icon:'health',color:'#223344'});
  original.budgets={recurring:{food:1000}};
  const input={groups:[
    ['Ristorazione','food','#884422',[['Ristorante','Pranzo','-Sera'],'-Bar'],'food'],
    ['Mostre','finance','#553322',['Stand']],
    ['-Progetti','custom','#445566',[['Evento','Ingresso']]]
  ]};
  const data=reload(C.copyCatalog(original,input));
  C.validate(data.categories,data.entries);
  assert.deepEqual(data.walletCatalog,{groups:3,subcategories:4,children:3});
  assert.equal(C.copyCatalog(data,input),data);
  assert.equal(C.get(data,'bcc',tx).name,'Ristorazione');
  assert.equal(C.get(data,'bcc',tx).subId,'Ristorante');
  assert.equal(C.resolve(data,'food','s1').sub,'Ristorante › Pranzo');
  assert.ok(C.resolve(data,'food','s2').subArchived);
  assert.ok(C.resolve(data,'food','s3').subArchived);
  assert.equal(C.resolve(data,'c1').color,'#223344');
  assert.ok(C.resolve(data,'c2').archived);
  assert.equal(C.resolve(data,'c2','s2').sub,'Evento › Ingresso');
  assert.deepEqual(data.budgets,original.budgets);
  assert.deepEqual(data.categories.rules,reload(original.categories.rules));
  assert.equal(C.get(original,'bcc',tx).name,'Bar e ristoranti');
  assert.throws(()=>C.copyCatalog(original,{groups:[...input.groups,['Errore','unknown','#FF0000',[]]]}));
  assert.equal(original.walletCatalog,undefined);
});

test('Eliminazione delle archiviate idempotente, senza ripristinare ID o creare metadati di importazione',()=>{
  const empty=M.empty();
  assert.equal(C.removeArchived(empty),empty);
  let data=C.create(empty,'Pasti fuori casa');
  data=C.merge(data,'food','c1');
  assert.equal(C.removeArchived(data),data);
  data=C.archive(data,'c1',true);
  const next=reload(C.removeArchived(data));
  C.validate(next.categories,next.entries);
  assert.equal('walletCatalog' in next,false);
  assert.equal(C.validChoice(next,'c1',''),false);
  assert.equal(C.validChoice(next,'food',''),false);
  assert.deepEqual(pick(next),['other','','auto']);
  assert.equal(C.resolve(C.create(next,'Pasti fuori casa'),'c2').name,'Pasti fuori casa');
  assert.equal(C.removeArchived(next),next);
});

test('Pulizia del catalogo importato: rami archiviati, foglie, regole, quote, filtri e budget',()=>{
  const {Categories:C,Splits:S,Stats,Budgets:B}=runInNewContext(
    ['manual','subicons','categories','transfers','splits','stats','budgets'].map(script).join('\n')+
    '\n;({Categories,Splits,Stats,Budgets})');
  const input={groups:[
    ['Casa','home','#557799',[['Affitto','Deposito','Canone'],['Condominio','Scale','Ascensore']]],
    ['Bar e ristoranti','food','#884422',[['Ristorante','Pranzo']]]
  ]};
  let data=C.copyCatalog(M.empty(),input);
  // Foglia isolata, figlia di un ramo archiviato, voce diretta, intera categoria e voce superstite.
  const source=[['home','s1'],['home','s3'],['home','Mutuo'],['food','s1'],['home','s2']];
  const expected=[['home','Affitto'],['home',''],['home',''],['other',''],['home','s2']];
  const rows=source.map((_,i)=>({...tx,localId:'esempio-'+i,title:'Negozio prova '+i}));
  source.forEach(([id,sub],i)=>{data=C.assign(data,'bcc',rows[i],id,sub,true);});
  const purchase={...tx,localId:'divisa',date:'2026-03-10',cents:-500};
  const raw=[{id:'bcc',transactions:[purchase]}];
  data=S.set(data,raw,'bcc',purchase,source.map(([id,sub])=>({id,sub,cents:100})));
  data.analysis=source.map(([category,sub],i)=>({name:'Filtro '+i,period:'month',filters:{category,sub,min:12}}));
  data.budgets={recurring:{all:10000,home:1000},'2026-03':{home:800,travel:200}};
  for (const sub of ['s1','Condominio','Mutuo']) data=C.archive(data,'home',true,sub);
  data=C.archive(data,'food',true);
  const before=reload(data), next=reload(C.removeArchived(data));
  assert.deepEqual(reload(data),before);
  C.validate(next.categories,next.entries);
  S.validate(next.splits,next.entries,next.links,next);
  B.validate(next.budgets,next);
  Stats.validate(next.analysis);
  assert.deepEqual(next.walletCatalog,before.walletCatalog);
  assert.equal(C.copyCatalog(next,input),next);
  assert.equal(C.removeArchived(next),next);
  assert.deepEqual(next.budgets,before.budgets);
  assert.ok(C.listFor(next,true).every(c=>!c.archived && c.options.every(o=>!o.archived)));
  for (const sub of ['s1','s3','s4','Condominio','Mutuo']) assert.equal(C.validChoice(next,'home',sub),false);
  assert.equal(C.validChoice(next,'food',''),false);
  assert.equal(C.resolve(next,'home','s2').sub,'Affitto › Canone');
  expected.forEach(([id,sub],i)=>{
    for (const account of ['bcc','tr']) {
      const c=C.get(next,account,rows[i]);
      assert.deepEqual([c.id,c.subId,c.source],[id,sub,account==='bcc'?'manual':'rule']);
    }
    assert.deepEqual(next.splits[0].parts[i],{id,sub,cents:100});
    assert.deepEqual(next.analysis[i].filters,{category:id,...(sub?{sub}:{}),min:12});
  });
  assert.deepEqual(pick(next,{title:'Rata mutuo',cents:-420}),['home','','auto']);
  assert.deepEqual(pick(next,{title:'Pranzo ristorante',cents:-420}),['other','','auto']);
  const totals=B.rows(next,S.apply(next,raw),'2026-03');
  assert.equal(totals.find(r=>r.id==='all').spent,500);
  assert.equal(totals.find(r=>r.id==='home').spent,400);
});

// L'elenco usa soltanto dati di prova. Il formato di copia precedente non includeva le icone dei figli.
const activeWallet={
  keep:[
    ['Nome gruppo',[['Sottovoce','cart',['Figlia','cat']],['Altra','restaurant']]],
    ['Bar e ristoranti',[['Ristorante','restaurant']]],
    ['Entrate',[['Stipendio','salary']]],
    ['Altro',[]]
  ],
  routes:{
    groceries:['Nome gruppo',{'':'Sottovoce'}],
    family:['Nome gruppo',{Regali:'Altra'}],
    food:['Bar e ristoranti',{Pizzeria:'Ristorante'}]
  }
};
function sampleGroups(){
  return [
    ['Nome gruppo','shopping','#286943',[['Sottovoce','Figlia'],'Altra']],
    ['Bar e ristoranti','food','#884422',['Ristorante']],
    ['Entrate','income','#13765A',['Stipendio']],
    ['Altro','other','#5E6570',[]]
  ];
}
function importedWallet(){
  return C.copyCatalog(M.empty(),{groups:sampleGroups()});
}

test('Recupero in un solo passaggio su archivio personale, con protezione delle modifiche',()=>{
  const base=M.reorder(M.create(M.fresh(),'Prova',430),['w1','cash']);
  const before=reload(base), request={...activeWallet,groups:sampleGroups()};
  const restored=reload(C.restoreCatalog(base,request));
  const staged=C.removeArchived(C.copyCatalog(base,request));
  assert.deepEqual(restored,reload(C.keepWallet(staged,request)));
  assert.deepEqual(reload(base),before);
  assert.deepEqual(reload(restored.wallets),before.wallets);
  assert.deepEqual(reload(restored.opening),before.opening);
  assert.equal(C.resolve(restored,'c1','s2').under,'s1');
  assert.throws(()=>C.restoreCatalog(restored,request));
  const renamed=C.rename(base,'food','Personalizzata');
  assert.throws(()=>C.restoreCatalog(renamed,request));
  assert.equal(C.resolve(renamed,'food').name,'Personalizzata');
  assert.throws(()=>C.restoreCatalog(base,{...request,keep:[]}));
  assert.deepEqual(reload(base),before);
});

test('Solo voci Wallet attive, con gli stessi ID, icone di tre livelli e giroconti interni',()=>{
  const data=importedWallet(), before=reload(data);
  const next=reload(C.keepWallet(data,activeWallet));
  assert.deepEqual(reload(data),before);
  C.validate(next.categories,next.entries);
  assert.deepEqual(reload(C.keepWallet(next,activeWallet)),next);
  assert.deepEqual(Array.from(C.listFor(next,true),c=>c.id).sort(),['c1','food','income','other','transfer']);
  assert.ok(C.listFor(next,true).every(c=>!c.archived && c.options.every(o=>!o.archived)));
  const ids=(d,id)=>Array.from(C.resolve(d,id).options,o=>o.id);
  assert.deepEqual(ids(next,'c1'),ids(before,'c1'));
  assert.deepEqual(ids(next,'food'),['Ristorante']);
  assert.deepEqual(ids(next,'income'),['Stipendio']);
  assert.deepEqual(ids(next,'other'),[]);
  assert.deepEqual(reload(C.style(next,'c1')),reload(C.style(before,'c1')));
  for(const [id,sub,icon] of [['c1','s1','cart'],['c1','s2','cat'],['c1','s3','restaurant'],
    ['food','Ristorante','restaurant'],['income','Stipendio','salary']]){
    assert.equal(C.style(next,id,sub).icon,icon);
    assert.equal(C.resolve(next,id,sub).subId,sub);
  }
  assert.equal(C.resolve(next,'c1','s2').under,'s1');
  assert.deepEqual(pick(next,{...tx,transfer:'matched'}),['transfer','','auto']);
  assert.deepEqual(pick(next,{title:'Stipendio',cents:1000}),['income','Stipendio','auto']);
  assert.deepEqual(pick(next,{title:'Rimborso',cents:1000}),['income','','auto']);
  assert.deepEqual(pick(next,{title:'Pagamento POS',cents:-100}),['other','','none']);
});

test('Il catalogo Wallet instrada anche quote, filtri, regole e budget senza cambiare i centesimi',()=>{
  const {Splits:S,Stats,Budgets:B}=runInNewContext(
    ['manual','subicons','categories','transfers','splits','stats','budgets'].map(script).join('\n')+
    '\n;({Splits,Stats,Budgets})');
  const source=[['groceries','Supermercato'],['family','Regali'],['food','Pizzeria'],
    ['food','Caffetteria'],['home','Affitto'],['c1','s2']];
  const expected=[['c1','s1'],['c1','s3'],['food','Ristorante'],['food',''],['other',''],['c1','s2']];
  const rows=source.map((_,i)=>({...tx,localId:'riga-'+i,title:'Negozio sintetico '+i}));
  let data=importedWallet();
  source.forEach(([id,sub],i)=>{data=C.assign(data,'bcc',rows[i],id,sub,true);});
  const purchase={...tx,localId:'suddivisa',date:'2025-02-20',cents:-600};
  const accounts=[{id:'bcc',transactions:[purchase]}];
  data=S.set(data,accounts,'bcc',purchase,source.map(([id,sub])=>({id,sub,cents:100})));
  data.analysis=source.map(([category,sub],i)=>({name:'Filtro '+i,period:'month',filters:{category,sub,min:12}}));
  data.budgets={recurring:{all:10000,groceries:700},'2025-02':{food:300}};
  const before=reload(data), next=reload(C.keepWallet(data,activeWallet));
  assert.deepEqual(reload(data),before);
  C.validate(next.categories,next.entries);
  S.validate(next.splits,next.entries,next.links,next);
  Stats.validate(next.analysis);
  B.validate(next.budgets,next);
  assert.deepEqual(next.budgets,{recurring:{all:10000,c1:700},'2025-02':{food:300}});
  expected.forEach(([id,sub],i)=>{
    for(const account of ['bcc','tr']){
      const c=C.get(next,account,rows[i]);
      assert.deepEqual([c.id,c.subId,c.source],[id,sub,account==='bcc'?'manual':'rule']);
    }
    assert.deepEqual(next.splits[0].parts[i],{cents:100,id,sub});
    assert.deepEqual(next.analysis[i].filters,{category:id,...(sub?{sub}:{}),min:12});
  });
  const spent=Object.fromEntries(B.rows(next,S.apply(next,accounts),'2025-02').map(r=>[r.id,r.spent]));
  assert.deepEqual(spent,{all:600,c1:300,food:200});
});

test('Le classificazioni automatiche seguono la destinazione anche dopo rinomina e unioni successive',()=>{
  let data=reload(C.keepWallet(importedWallet(),activeWallet));
  const auto=(title,id,sub)=>assert.deepEqual(pick(data,{title,cents:-80}),[id,sub,'auto']);
  auto('Conad','c1','Sottovoce');
  auto('Regalo','c1','Altra');
  auto('Pizzeria','food','Ristorante');
  auto('Bar Milano','food','');
  auto('Affitto','other','');
  data=reload(C.rename(C.rename(data,'c1','Gruppo aggiornato'),'c1','Negozio','s1'));
  auto('Conad','c1','Negozio');
  data=reload(C.merge(data,'c1','s1','s3'));
  C.validate(data.categories,data.entries);
  auto('Regalo','c1','Negozio');
  data=reload(C.merge(data,'c1','other'));
  C.validate(data.categories,data.entries);
  auto('Regalo','other','');
  auto('Conad','other','');
});

test('Voci personali inattese e budget sovrapposti interrompono la pulizia senza modificare il registro',()=>{
  const base=importedWallet();
  for(const data of [
    C.create(base,'Personale'),
    C.create(base,'Personale','food'),
    C.create(base,'Personale','c1',null,'s1'),
    C.rename(base,'home','Nome personale','Affitto'),
    C.rename(base,'food','Colazioni personali','Caffetteria'),
    {...base,budgets:{recurring:{groceries:700},'2025-02':{c1:1200}}}
  ]){
    const before=reload(data);
    assert.throws(()=>C.keepWallet(data,activeWallet));
    assert.deepEqual(reload(data),before);
  }
});

test('Le differenze personali richiedono una decisione, le corrispondenze mancanti fermano il confronto',()=>{
  const base=C.create(importedWallet(),'Segnaposto','c1',null,'s1'), before=reload(base);
  const review=[];
  const proposed=C.keepWallet(base,activeWallet,review);
  assert.deepEqual(reload(base),before);
  assert.deepEqual(review,['Nome gruppo › Sottovoce › Segnaposto']);
  assert.ok(!C.resolve(proposed,'c1').subs.some(name=>name.includes('Segnaposto')));
  const renamed=C.rename(base,'c1','Nome cambiato','s2');
  assert.throws(()=>C.keepWallet(renamed,activeWallet,[]),e=>/^missing-\d+-\d+-\d+$/.test(e.catalogIssue));
  assert.equal(renamed.walletCatalog.aligned,undefined);
});

test('Una variante ortografica e un nome predefinito equivalente mantengono gli ID',()=>{
  const base=C.copyCatalog(M.empty(),{groups:[['Acquisti','shopping','#AA4466',['Casa, giardino']]]});
  const keep=[['Acquisti',[['Casa e giardino','home'],['Abbigliamento e scarpe','shirt']]],['Entrate',[]],['Altro',[]]];
  const routes={shopping:['Acquisti',{Abbigliamento:'Abbigliamento e scarpe'}]};
  const next=C.keepWallet(base,{keep,routes});
  assert.equal(C.resolve(next,'shopping','s1').sub,'Casa e giardino');
  assert.equal(C.resolve(next,'shopping','Abbigliamento').subStyle.icon,'shirt');
  assert.equal(C.resolve(next,'shopping','Abbigliamento').sub,'Abbigliamento e scarpe');
  assert.equal(next.walletCatalog.aligned.restored,0);
  assert.equal(C.resolve(base,'shopping','s1').sub,'Casa, giardino');
  C.validate(next.categories,next.entries);
});

test('Il recupero di una voce mancante è limitato ai percorsi espliciti del catalogo verificato',()=>{
  const base=importedWallet();
  const spec=reload(activeWallet);
  spec.keep[0][1].push(['Nuova voce','gift']);
  assert.throws(()=>C.keepWallet(base,spec));
  const next=C.keepWallet(base,{...spec,aliases:{'0-2':[]}});
  assert.equal(next.walletCatalog.aligned.restored,1);
  assert.ok(C.resolve(next,'c1').options.some(o=>o.name==='Nuova voce' && o.icon==='gift'));
});
