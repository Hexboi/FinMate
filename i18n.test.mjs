import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

const source=name=>readFileSync(new URL('./android/'+name,import.meta.url),'utf8');
const page=source('index.html').replace(/\/\* ([\w-]+\.js) \*\//g,(_,name)=>source(name==='mobile.js'?'personal.js':name));
const langCode=page.slice(page.indexOf('/* app-locale */'),page.indexOf('const $ = id'));
const ledger=page.match(/<script id="ledgerCore">([\s\S]+?)<\/script>/)[1];

for(const [resolved,caption,example] of [['it','Saldo totale','1.234,56'],['en','Total balance','1,234.56'],
  ['fr','Solde total','1\u202f234,56'],['es','Saldo total','1.234,56']]){
  test('Lingua '+resolved+' · etichette, input e archivio',()=>{
    const window={FINMATE_LOCALE:{resolved}};
    const root={querySelectorAll:()=>[]};
    const document={documentElement:{},body:root,getElementById:()=>({content:root}),createTreeWalker:()=>({nextNode:()=>false})};
    const {L,inputCents,Manual,Categories}=runInNewContext(ledger+'\n'+langCode+'\n;({L,inputCents,Manual,Categories})',
      {window,self:window,document,NodeFilter:{SHOW_TEXT:4}});
    assert.equal(document.documentElement.lang,resolved);
    assert.equal(L('Saldo totale'),caption);
    assert.equal(inputCents(example),123456);
    assert.equal(inputCents('1,2.34'),null);
    assert.equal(inputCents('1.234,5.6'),null);
    assert.equal(inputCents('-0,05'),-5);
    const data=Categories.create(Manual.create(Manual.empty(),'Saldo totale',0),'Movimenti');
    const original=JSON.stringify(data);
    assert.equal(Manual.names(data).w1,'Saldo totale');
    assert.ok(Categories.listFor(data).some(c=>c.name==='Movimenti'));
    const defaultCat=Categories.resolve(data,'food','Caffetteria');
    assert.equal(defaultCat.subId,'Caffetteria');
    assert.equal(defaultCat.sub,L('Caffetteria'));
    assert.equal(JSON.stringify(data),original);
    for(const [key,translations] of Object.entries(window).filter(([k])=>k.endsWith('Text')).flatMap(([,v])=>Object.entries(v))){
      assert.equal(translations.length,3,key);
      assert.ok(translations.every(v=>v.trim().length),key);
    }
  });
}
