// Supporto facoltativo per registrare FinMate dal PC del titolare.
// Il canale USB riceve un certificato pubblico e si chiude dopo la lettura o la scadenza.
import {createServer} from 'node:http';
import {randomBytes, X509Certificate} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const pages = new Map(['/privacy','/terms'].map(path =>
  [path, readFileSync(new URL('.'+path+'.txt',import.meta.url),'utf8')]));
const html = readFileSync(new URL('./transfer.html',import.meta.url),'utf8');
const host='127.0.0.1';
const port=48973;
const origin='http://'+host+':'+port;

export function parsePublicCert(text) {
  const clean=text.trim().replaceAll('\r\n','\n');
  if (clean.length>5000 || !/^-----BEGIN CERTIFICATE-----\n[A-Za-z0-9+/=\n]+\n-----END CERTIFICATE-----$/.test(clean))
    throw Error('Formato non valido');
  const cert=new X509Certificate(clean);
  if(cert.publicKey.asymmetricKeyType!=='rsa' || cert.publicKey.asymmetricKeyDetails.modulusLength!==4096 ||
      !cert.verify(cert.publicKey) || cert.toString().replaceAll('\n','')!==clean.replaceAll('\n',''))
    throw Error('Certificato non valido');
  return cert;
}

export function endpoint({inbox,readback,appId,served=()=>{},received=()=>{},done=()=>{}}={}) {
  if(appId!=null && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(appId)) throw Error('ID non valido');
  const label=appId ? readFileSync(new URL('./id.html',import.meta.url),'utf8').replace('{{id}}',appId) : null;
  let cert,used=false;
  return createServer({maxHeaderSize:8192,requestTimeout:15000},async(req,res)=>{
    const send=(status,body='',type='text/plain')=>res.writeHead(status,{
      'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',
      'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY',
      'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    }).end(body);
    if(req.headers.host!==host+':'+port) return send(403);
    if(req.method==='GET'){
      if(pages.has(req.url)) return send(200,pages.get(req.url));
      if(inbox && req.url===inbox && !cert && !used) {
        res.once('finish',served);
        return send(200,label || html,'text/html');
      }
      if(readback && req.url===readback && cert && !used){
        const pem=cert.toString();
        cert=undefined;
        used=true;
        res.on('finish',done);
        return send(200,pem);
      }
      return send(404);
    }
    if(label || !inbox || req.url!==inbox || req.method!=='POST' || used || cert || req.headers.origin!==origin ||
       req.headers['content-type']!=='text/plain' || req.headers['x-finmate']!=='certificate')return send(403);
    try{
      let body='';
      for await(const part of req){
        body+=part.toString('utf8');
        if(body.length>5000)return send(413);
      }
      if(used || cert)return send(409);
      const candidate=parsePublicCert(body);
      cert=candidate;
      received(cert.fingerprint256);
      return send(200,cert.fingerprint256);
    }catch{ return send(400); }
  });
}

function start(){
  const args=process.argv.slice(2);
  const firefox=args.at(-1)==='--firefox';
  if(firefox)args.pop();
  const [adb,phone,appId]=args;
  if(args.length>3 || (firefox&&!phone))throw Error('Parametri non validi');
  if(adb && !/^[A-Za-z0-9.-]+$/.test(phone||'')) throw Error('Indicare il dispositivo USB');
  const device=(...args)=>execFileSync(adb,['-s',phone,...args],{encoding:'utf8',timeout:8000,windowsHide:true}).trim();
  const tcp='tcp:'+port;
  const path=()=>'/'+randomBytes(20).toString('hex');
  const inbox=adb?path():null, readback=adb?path():null;
  let attached=false;
  function detach(){
    if(!attached)return;
    try{
      if(device('reverse','--list').split(/\r?\n/).some(line=>line.endsWith(' '+tcp+' '+tcp)))
        device('reverse','--remove',tcp);
      attached=false;
    }catch{console.warn('Verificare il collegamento USB sulla porta '+port);}
  }
  let delivered=false;
  const server=endpoint({inbox,readback,appId,
    served:()=>{
      if(!delivered)console.log(appId?'Pagina ID servita al browser via USB.':'Modulo certificato servito al browser via USB.');
      delivered=true;
    },
    received:f=>{console.log('Ricevuto certificato pubblico. SHA-256',f); console.log('Lettura locale',origin+readback);},
    done:()=>{console.log('Certificato trasferito. Chiusura tra 60 secondi.');setTimeout(stop,60000).unref();}
  });
  const stop=()=>{detach();server.close();server.closeAllConnections();};
  process.once('exit',detach);
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,stop);
  server.listen(port,host,()=>{
    console.log('Pagine locali',origin+'/privacy',origin+'/terms');
    if(!adb)return;
    try{
      if(device('get-state')!=='device')throw Error('Dispositivo non disponibile');
      device('reverse','--no-rebind',tcp,tcp);
      attached=true;
      const target=firefox?['-p','org.mozilla.firefox']:[];
      const result=device('shell','am','start','-W','--user','current','-a','android.intent.action.VIEW',
        '-c','android.intent.category.BROWSABLE','-d',origin+inbox,...target);
      if(!result.includes('Status: ok'))throw Error('Browser non avviato');
      console.log('Apertura richiesta, in attesa del browser. Scadenza 15 minuti.');
      setTimeout(()=>{
        if(!delivered&&server.listening)console.warn('Il browser non ha richiesto la pagina. Sblocca il telefono e controlla il browser. Se necessario, riavvia il modulo con --firefox.');
      },12000).unref();
      setTimeout(stop,900000).unref();
    }catch{stop();process.exitCode=1;console.error('Verificare il dispositivo e la disponibilità della porta USB');}
  });
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url))start();
