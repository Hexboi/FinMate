import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {rootCertificates} from 'node:tls';
import {once} from 'node:events';
import {request} from 'node:http';
import {parsePublicCert,endpoint} from './local.mjs';

test('Trasferimento locale del solo certificato pubblico con lettura singola',async t=>{
  const sample=rootCertificates.find(pem=>{try{return !!parsePublicCert(pem)}catch{return false}});
  assert.ok(sample);
  for(const body of ['','codice','-----BEGIN PRIVATE KEY-----\nAA\n-----END PRIVATE KEY-----',sample+'\n'+sample,sample+'x', 'a'.repeat(5001)])
    assert.throws(()=>parsePublicCert(body));
  let seen;
  const server=endpoint({inbox:'/phone',readback:'/pc',received:x=>seen=x});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  function send(path,body,extra={}){
    const headers={'Host':'127.0.0.1:48973','Origin':'http://127.0.0.1:48973','Content-Type':'text/plain','X-FinMate':'certificate',...extra};
    return new Promise((ok,fail)=>{
      const req=request({hostname:'127.0.0.1',port:server.address().port,path,method:body?'POST':'GET',headers},res=>{
        let text='';
        res.setEncoding('utf8');
        res.on('data',part=>text+=part);
        res.on('end',()=>ok([res.statusCode,text]));
      });
      req.on('error',fail);req.end(body);
    });
  }
  for(const path of ['/privacy','/terms','/phone'])assert.match((await send(path))[1],/FinMate ·/i);
  assert.equal((await send('/privacy',null,{Host:'example.org'}))[0],403);
  assert.equal((await send('/pc'))[0],404);
  assert.equal((await send('/phone',sample,{'Origin':'https://example.org'}))[0],403);
  assert.equal((await send('/phone',sample,{'X-FinMate':''}))[0],403);
  assert.equal((await send('/phone','invalid'))[0],400);
  assert.equal((await send('/phone','a'.repeat(5001)))[0],413);
  assert.equal(seen,undefined);
  assert.equal((await send('/phone',sample))[0],200);
  assert.equal(seen,parsePublicCert(sample).fingerprint256);
  assert.equal((await send('/phone',sample))[0],403);
  assert.equal((await send('/phone'))[0],404);
  assert.deepEqual(await send('/pc'),[200,parsePublicCert(sample).toString()]);
  assert.equal((await send('/pc'))[0],404);
});

test('Pagina ID personale in sola lettura, separata dal certificato e dai documenti',async t=>{
  // UUID sintetico che non identifica alcuna registrazione.
  const appId=[8,4,4,4,12].map(size=>'0'.repeat(size)).join('-');
  assert.throws(()=>endpoint({inbox:'/id',appId:'valore non valido'}),/ID non valido/);
  let served=0;
  const server=endpoint({inbox:'/id',readback:'/pc',appId,served:()=>served++});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  function send(path,method='GET'){
    const headers={Host:'127.0.0.1:48973',Origin:'http://127.0.0.1:48973','Content-Type':'text/plain','X-FinMate':'certificate'};
    return new Promise((ok,fail)=>{
      const req=request({hostname:'127.0.0.1',port:server.address().port,path,method,headers},res=>{
        let body='';
        res.setEncoding('utf8');
        res.on('data',chunk=>body+=chunk);
        res.on('end',()=>ok({status:res.statusCode,headers:res.headers,body}));
      });
      req.on('error',fail);
      req.end();
    });
  }
  await send('/privacy');
  await send('/id','POST');
  await send('/non-esiste');
  assert.equal(served,0);
  const page=await send('/id');
  assert.equal(served,1);
  assert.equal(page.status,200);
  assert.equal(page.headers['cache-control'],'no-store');
  assert.match(page.headers['content-type'],/^text\/html/);
  assert.match(page.body,/<title>FinMate · ID applicazione<\/title>/);
  assert.match(page.body,/<input readonly/);
  assert.ok(page.body.includes('value="'+appId+'"'));
  assert.doesNotMatch(page.body,/\{\{id\}\}|<textarea/);
  assert.equal((await send('/id','POST')).status,403);
  assert.equal((await send('/pc')).status,404);
  for(const path of ['/privacy','/terms']){
    const doc=await send(path);
    assert.equal(doc.status,200);
    assert.ok(doc.body.startsWith('FinMate · '));
    assert.ok(!doc.body.includes(appId));
  }
});
