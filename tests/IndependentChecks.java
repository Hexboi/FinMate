package it.finmate.core;

import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.net.Uri;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONObject;

// Esclusivamente nell'APK testOnly per emulatore. Nessun accesso a servizi reali.
public final class IndependentChecks extends Instrumentation {
    private MainActivity activity;
    private WebView web;
    private String phase="start";
    private int checks=0;
    @Override public void onCreate(Bundle args){super.onCreate(args); start();}
    private void step(String value){
        phase=value;
        Bundle line=new Bundle();line.putString("stream",value+"\n");sendStatus(1,line);
    }
    private void check(boolean ok,String name){if(!ok)throw new AssertionError(name);checks++;}
    private WebView findWeb(View view){
        if(view instanceof WebView)return (WebView)view;
        if(view instanceof ViewGroup){
            ViewGroup group=(ViewGroup)view;
            for(int i=0;i<group.getChildCount();i++){
                WebView w=findWeb(group.getChildAt(i));
                if(w!=null)return w;
            }
        }
        return null;
    }
    private void launch() throws Exception {
        activity=(MainActivity)startActivitySync(new Intent(getTargetContext(),MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        runOnMainSync(()->web=findWeb(activity.getWindow().getDecorView()));
        check(web!=null,"missing WebView");
    }
    private String js(String script)throws Exception{
        CountDownLatch done=new CountDownLatch(1);
        AtomicReference<String> result=new AtomicReference<>();
        runOnMainSync(()->web.evaluateJavascript("(()=>{try{"+script+"}catch(e){return 'ERROR '+e.message}})()",s->{result.set(s);done.countDown();}));
        check(done.await(10,TimeUnit.SECONDS),"JS timeout");
        return result.get();
    }
    private void until(String condition)throws Exception{
        long end=SystemClock.elapsedRealtime()+12000;
        String s="";
        do{
            SystemClock.sleep(120);
            s=js("return !!("+condition+")");
            if("true".equals(s))return;
        }while(SystemClock.elapsedRealtime()<end);
        String diag=js("return [typeof Mobile,typeof walletData,typeof bankLoaded,document.querySelector('#mobileStatus')?.innerText,document.querySelector('#mobilePanel')?.innerText.slice(0,200),document.body?.innerText.slice(0,160)]");
        throw new AssertionError(condition+" "+s+" "+diag);
    }
    private void click(String id)throws Exception{
        until("$('"+id+"') && !$('"+id+"').disabled");
        check("true".equals(js("$('"+id+"').click();return true")),"cannot click "+id);
    }

    // Tre consensi indipendenti in memoria. I saldi e i movimenti vengono dal simulatore locale.
    private void threeBankChecks() throws Exception {
        step("Three simulated banks and independent renewals");
        long now=System.currentTimeMillis();
        JSONObject state=new JSONObject();
        IndependentDemo demo=new IndependentDemo(state,now);
        String[] ids={"bcc","tasca","tr"};
        String[] banks={"BCC ravennate forlivese e imolese","CartaBCC","Trade Republic"};
        int[] expected={125040,21510,80000};
        check(AisLedger.snapshot(state).getJSONArray("accounts").length()==0,"empty bank ledger");
        for(int pass=0;pass<2;pass++)for(int i=0;i<ids.length;i++){
            String id=ids[i], bank=banks[i];
            boolean card="tasca".equals(id), trade="tr".equals(id);
            String uid=java.util.UUID.randomUUID().toString();
            String hash=card?"example-3":trade?"example-2":"example-1";
            String previous=pass==0?null:state.getJSONObject(id).getJSONArray("transactions").getJSONObject(0).getString("localId");
            AisRemote simulated=(path,body,interactive)->{
                if("/auth".equals(path)){
                    check(bank.equals(body.getJSONObject("aspsp").getString("name")),"institution requested");
                    return new JSONObject().put("url","https://auth.enablebanking.com/simulation");
                }
                if("/sessions".equals(path)){
                    check("simulated".equals(body.getString("code")),"simulated session");
                    JSONObject account=new JSONObject().put("uid",uid).put("identification_hash",hash)
                        .put("currency",trade?"EUR":"XXX").put("cash_account_type",card?"CARD":"CACC");
                    if(card)account.put("product","TASCA **** 1234");
                    if(trade)account.put("product","CHECKING_ACCOUNT");
                    return new JSONObject().put("status","AUTHORIZED").put("psu_type","personal")
                        .put("aspsp",new JSONObject().put("name",bank).put("country","IT"))
                        .put("access",new JSONObject().put("valid_until",AisFlow.iso(now+89*AisFlow.DAY)))
                        .put("accounts",new JSONArray().put(account));
                }
                if(path.startsWith("/accounts/"))check(path.startsWith("/accounts/"+uid+"/"),"isolated account request");
                JSONObject result=demo.call(path,body,interactive);
                if(path.endsWith("/balances")){
                    JSONObject balance=result.getJSONArray("balances").getJSONObject(0);
                    if(card)balance.put("balance_type","FWAV");
                    if(trade)balance.put("balance_type","OTHR").put("name","AVAILABLE");
                }
                return result;
            };
            PersonalAis.start(simulated,state,bank,pass==0?null:id,(trade?90L:180L)*86400,now);
            String nonce=state.getJSONObject("pending").getString("state");
            Uri callback=Uri.parse(PersonalAis.HTTPS+"?state="+nonce+"&code=simulated");
            PersonalAis.exchange(simulated,state,PersonalAis.consume(state,callback,now),now);
            JSONArray choices=state.getJSONObject("choice").getJSONArray("items");
            check(choices.length()==1 && (pass==1)==choices.getJSONObject(0).has("existing"),"single candidate "+id);
            check(PersonalAis.select(state,new JSONArray().put(0),now).equals(java.util.Collections.singletonList(id)),"selected "+id);
            check(AisFlow.update(simulated,state,id,now,true),"read "+id);
            JSONObject item=state.getJSONObject(id);
            check(uid.equals(item.getString("uid")) && "ok".equals(item.getString("status")) &&
                item.getJSONObject("balance").getInt("cents")==expected[i],"balance "+id);
            String local=item.getJSONArray("transactions").getJSONObject(0).getString("localId");
            check(previous==null || previous.equals(local),"stable movement "+id);
            JSONArray snapshot=AisLedger.snapshot(state).getJSONArray("accounts");
            check(snapshot.length()==(pass==0?i+1:3),"no duplicate accounts");
            for(int j=0;j<snapshot.length();j++){
                JSONObject row=snapshot.getJSONObject(j);
                check(ids[j].equals(row.getString("id")) && banks[j].equals(row.getString("bank")) &&
                    row.getJSONObject("balance").getInt("cents")==expected[j],"coexistence "+ids[j]);
            }
        }
    }

    private void nativeChecks() throws Exception {
        threeBankChecks();
        step("Dynamic ledger");
        DynamicLedgerCheck.run();
        step("Personal authorization and return");
        long now=System.currentTimeMillis();
        JSONObject state=new JSONObject();
        AisRemote source=new IndependentDemo(state,now);
        JSONObject catalog=PersonalAis.catalog(source);
        check(catalog.length()==2,"catalog");
        String bank=IndependentDemo.ONE;
        PersonalAis.start(source,state,bank,null,catalog.getLong(bank),now);
        String nonce=state.getJSONObject("pending").getString("state");
        String prefix=PersonalAis.HTTPS+"?state=";
        for(String invalid:new String[]{prefix+"bad&code=x",prefix+nonce+"&code=x&code=y",prefix+nonce+"&code=x#fragment"}){
            try {PersonalAis.consume(state,Uri.parse(invalid),now);throw new AssertionError("invalid return");}
            catch(AisFlow.AuthError ok){check(state.has("pending"),"keep pending");}
        }
        Uri good=Uri.parse(prefix+nonce+"&code=simulated");
        JSONObject claim=PersonalAis.consume(state,good,now);
        try { PersonalAis.consume(state,good,now);throw new AssertionError("replay"); }
        catch(AisFlow.AuthError ok){check(!state.has("pending"),"consume nonce");}
        PersonalAis.exchange(source,state,claim,now);
        check(AisFlow.accountIds(state).isEmpty(),"before selection");
        String id=PersonalAis.select(state,new JSONArray().put(1),now).get(0);
        check(AisFlow.accountIds(state).size()==1,"single account");
        String uid=state.getJSONObject(id).getString("uid");
        check(AisFlow.update(source,state,id,now,true),"read");
        check("ok".equals(state.getJSONObject(id).optString("status")),"demo read "+state.getJSONObject(id).optString("detail"));
        String local=state.getJSONObject(id).getJSONArray("transactions").getJSONObject(0).getString("localId");
        PersonalAis.start(source,state,bank,id,catalog.getLong(bank),now);
        String second=state.getJSONObject("pending").getString("state");
        PersonalAis.exchange(source,state,PersonalAis.consume(state,Uri.parse(prefix+second+"&code=simulated"),now),now);
        check(state.getJSONObject("choice").getJSONArray("items").length()==1,"renew original");
        check(id.equals(PersonalAis.select(state,new JSONArray().put(0),now).get(0)),"stable id");
        check(!uid.equals(state.getJSONObject(id).getString("uid")),"new uid");
        check(AisFlow.update(source,state,id,now,true),"new read");
        check(local.equals(state.getJSONObject(id).getJSONArray("transactions").getJSONObject(0).getString("localId")),"same transaction");
        check(!AisLedger.snapshot(state).toString().contains("example-"),"hidden hash");
        JSONObject clean=new JSONObject();
        AisRemote none=(path,body,interactive)->source.call(path,body,interactive).put("accounts",new JSONArray());
        try {PersonalAis.exchange(none,clean,claim,now);throw new AssertionError("empty accounts");}
        catch(AisFlow.AuthError ok){check("NOT_LINKED".equals(ok.stage) && clean.length()==0,"no linked accounts");}
        step("Identity safeguards, disabled accounts, scheduled reading");
        AisRemote disabled=(path,body,interactive)->source.call(path,body,interactive)
                .put("accounts",new JSONArray().put(new JSONObject().put("currency","EUR")));
        try {PersonalAis.exchange(disabled,clean,claim,now);throw new AssertionError("disabled");}
        catch(AisFlow.AuthError ok){check("NOT_LINKED".equals(ok.stage),"no authorized accounts");}
        AisRemote conflict=(path,body,interactive)->{
            JSONObject response=source.call(path,body,interactive);
            response.getJSONArray("accounts").getJSONObject(1).put("identification_hash","changed");
            return response;
        };
        try {PersonalAis.exchange(conflict,state,claim,now);throw new AssertionError("same IBAN, changed identity");}
        catch(AisFlow.AuthError ok){check("PERSONAL_ACCOUNT".equals(ok.stage) && !state.has("choice"),"no duplicate IBAN");}
        AisRemote cards=(path,body,interactive)->{
            JSONObject response=source.call(path,body,interactive);
            for(int i=0;i<2;i++)
                response.getJSONArray("accounts").getJSONObject(i).put("account_id",new JSONObject())
                        .put("cash_account_type","CARD").put("product","Carta **** 1234");
            return response;
        };
        PersonalAis.exchange(cards,clean,claim,now);
        JSONArray options=clean.getJSONObject("choice").getJSONArray("items");
        check(!options.getJSONObject(0).getString("name").equals(options.getJSONObject(1).getString("name")) &&
                options.getJSONObject(1).getString("name").contains("1234"),"card names");
        java.time.ZoneId zone=java.time.ZoneOffset.UTC;
        AisSchedule.initializeAccount(state.getJSONObject(id),now,zone);
        JSONObject root=new JSONObject().put("mode","phone").put("phone",state).put("auto",true);
        java.time.Clock today=java.time.Clock.fixed(java.time.Instant.ofEpochMilli(now),zone);
        java.time.Instant nextMorning=today.instant().atZone(zone).toLocalDate().plusDays(1).atTime(8,0).atZone(zone).toInstant();
        java.time.Clock future=java.time.Clock.fixed(nextMorning,zone);
        check(PersonalSync.refresh(root,source,java.time.Clock.offset(future,java.time.Duration.ofMinutes(-1)),
                PersonalSync.Origin.JOB,null,false,data->{})==0,"before 08:00");
        check(PersonalSync.refresh(root,source,today,PersonalSync.Origin.RESUME,null,false,data->{})==0,"no early automatic");
        check(PersonalSync.refresh(root,source,future,PersonalSync.Origin.JOB,null,false,data->{})==1,"one scheduled read");
        check("ok".equals(state.getJSONObject(id).getString("status")),"automatic read success");
        check(PersonalSync.refresh(root,source,future,PersonalSync.Origin.RESUME,null,false,data->{})==0,"no duplicate on resume");
        check(PersonalSync.refresh(root,source,future,PersonalSync.Origin.MANUAL,id,false,data->{})==0,"respect cooldown");
        root.put("auto",false);
        check(PersonalSync.refresh(root,source,java.time.Clock.offset(future,java.time.Duration.ofDays(1)),
            PersonalSync.Origin.JOB,null,false,data->{})==0,"disabled job");
        step("Local notices and isolated return URL");
        check(NoticeActivity.documentName(PersonalAis.HTTPS)==null &&
              NoticeActivity.documentName(NoticeActivity.PRIVACY+"?bad=1")==null,"reject other links");
        for(String url:new String[]{NoticeActivity.PRIVACY,NoticeActivity.TERMS}){
            try(java.io.InputStream doc=getTargetContext().getAssets().open(NoticeActivity.documentName(url))){
                check(doc.available()>200,"included notice");
            }
        }
        step("Keystore and configuration");
        Context c=getTargetContext();
        MobileSync.Result cert=PersonalSync.run(c,new JSONObject().put("action","certificate"),null);
        check(cert.copy!=null && cert.copy.startsWith("-----BEGIN CERTIFICATE-----"),"public certificate");
        check(!cert.panel.toString().contains("BEGIN CERTIFICATE"),"native only");
        check(PersonalAis.HTTPS.equals(PersonalSync.run(c,new JSONObject().put("action","redirect"),null).copy),"redirect");
    }
    // Coordinate relative alla WebView. Il gesto passa dal normale percorso touch
    // Android, senza simulare eventi DOM o chiamare la funzione di riordino.
    private void touch(String from,String to) throws Exception {
        String source="document.querySelector("+JSONObject.quote(from)+")";
        String target=to==null?source:"document.querySelector("+JSONObject.quote(to)+")";
        until(source+" && "+target+" && !pendingWallet");
        js(source+".scrollIntoView({block:'center',behavior:'instant'});return true");
        // Una riga di sottocategoria può avere più figli fra le due maniglie.
        if(to!=null && from.contains("catalogGrip-")){
            js("const sheet=document.querySelector('.sheet'),head=$('sheetHead').getBoundingClientRect();"+
               "const a="+source+".getBoundingClientRect(),b="+target+".getBoundingClientRect();"+
               "sheet.scrollTop+=(a.top+b.bottom-head.bottom-sheet.getBoundingClientRect().bottom)/2;return true");
        }
        String points="const a="+source+",b="+target+";"+
            "const p=a.getBoundingClientRect(),q=b.getBoundingClientRect();"+
            "const x=p.left+p.width/2,y=p.top+p.height/2;"+
            "const v=q.top+q.height*(a===b ? 0.5 : 0.72);"+
            "if(!a.contains(document.elementFromPoint(x,y))||!b.contains(document.elementFromPoint(x,v)))return null;"+
            "return [x*devicePixelRatio,y*devicePixelRatio,v*devicePixelRatio]";
        until("(()=>{"+points+"})()");
        JSONArray xy=new JSONArray(js(points));
        float x=(float)xy.getDouble(0),start=(float)xy.getDouble(1),end=(float)xy.getDouble(2);
        int moves=to==null?0:12;
        MotionEvent.PointerProperties finger=new MotionEvent.PointerProperties();
        finger.id=0;finger.toolType=MotionEvent.TOOL_TYPE_FINGER;
        long down=SystemClock.uptimeMillis();
        for(int i=0;i<=moves+1;i++){
            int action=i==0?MotionEvent.ACTION_DOWN:i>moves?MotionEvent.ACTION_UP:MotionEvent.ACTION_MOVE;
            float y=i==0?start:i>moves?end:start+(end-start)*i/moves;
            runOnMainSync(()->{
                MotionEvent.PointerCoords point=new MotionEvent.PointerCoords();
                point.x=x;point.y=y;point.pressure=action==MotionEvent.ACTION_UP?0:1;point.size=1;
                MotionEvent e=MotionEvent.obtain(down,SystemClock.uptimeMillis(),action,1,
                    new MotionEvent.PointerProperties[]{finger},new MotionEvent.PointerCoords[]{point},
                    0,0,1,1,0,0,InputDevice.SOURCE_TOUCHSCREEN,0);
                try {web.dispatchTouchEvent(e);} finally {e.recycle();}
            });
            if(i<=moves)SystemClock.sleep(i==0?48:20);
        }
    }

    private void walletOrderChecks() throws Exception {
        step("Manual wallets, touch drag and persistence");
        click("mobileSkip");
        until("$('backdrop').hidden");
        click("manageWallets");
        for(int i=1;i<=2;i++){
            click("walletNew");
            until("$('walletName') && $('walletOpening')");
            js("$('walletName').value='Portafoglio "+i+"';$('walletOpening').value='"+i+"';return true");
            click("walletSave");
            until("!pendingWallet && $('wallets') && walletData.opening.w"+i+"==="+(100*i));
        }
        String order="Array.from(document.querySelectorAll('#wallets .walletRow'),r=>r.dataset.id).join(',')";
        until(order+"==='cash,w1,w2'");
        touch("#walletGrip-w1","#walletGrip-w2");
        until("!pendingWallet && "+order+"==='cash,w2,w1'");
        check("true".equals(js("return !$('walletForm') && !$('sheetBody').querySelector('[data-wallet-detail]') && $('walletMoves-w1').hidden")),"drag opened wallet");

        runOnMainSync(()->activity.finish());waitForIdleSync();
        launch();
        until("walletData && bankLoaded && $('backdrop').hidden");
        click("manageWallets");
        until(order+"==='cash,w2,w1' && walletData.opening.w1===100 && walletData.opening.w2===200");
        touch("#wallets .walletRow[data-id=w2] .walletOpen",null);
        until("document.querySelector('[data-wallet-detail=w2]')");
        click("close");
        touch("#walletGrip-w2",null);
        until("!$('walletMoves-w2').hidden && $('walletGrip-w2').getAttribute('aria-expanded')==='true'"+
              " && !$('walletUp-w2').disabled && !$('walletDown-w2').disabled");
        click("walletDown-w2");
        until("!pendingWallet && "+order+"==='cash,w1,w2'");

        step("Three linked accounts, preferences and movement filter");
        String sample="window.renderMoney({accounts:[1,2,3].map(n=>({id:'bank000000000000000'+n,"+
                "kind:n===2?'card':'account',name:'Istituto '+n,status:'ok',transactions:[],"+
                "balance:{currency:'EUR',type:'CLAV',cents:n*1000}}))});return true";
        check("true".equals(js(sample)),"synthetic accounts");
        String banks="Array.from(document.querySelectorAll('#accounts .walletRow'),r=>r.dataset.id.slice(-1)).join('')";
        until(banks+"==='123'");
        touch("#walletGrip-bank0000000000000001","#walletGrip-bank0000000000000003");
        until("!pendingWallet && "+banks+"==='231' && "+order+"==='cash,w1,w2'");
        until("bankAccounts.map(a=>a.balance.cents).join(',')==='1000,2000,3000'");
        runOnMainSync(()->activity.finish());waitForIdleSync();
        launch();
        until("walletData && bankLoaded && $('backdrop').hidden");
        check("true".equals(js(sample)),"repeat account refresh");
        click("manageWallets");
        until(banks+"==='231' && "+order+"==='cash,w1,w2'");
        click("close");
        click("filter");
        until("Array.from(document.querySelectorAll('#sheetBody .choice[data-account^=bank]'),r=>r.dataset.account.slice(-1)).join('')==='231'");
    }

    private void ledgerAccount(String id) throws Exception {
        click("filter");
        String choice="Array.from(document.querySelectorAll('#sheetBody .choice')).find(b=>b.dataset.account==="+JSONObject.quote(id)+")";
        until(choice);
        check("true".equals(js(choice+".click();return true")),"choose account "+id);
        until("$('backdrop').hidden && filter==="+JSONObject.quote(id));
    }

    private void investmentLedgerChecks() throws Exception {
        step("Trade Republic, categorize a single debit and confirm its investment");
        click("close"); // Chiude il selettore rimasto aperto dopo il controllo dell'ordine.
        until("$('backdrop').hidden && !Mobile.demo() && !pendingWallet");
        String sample="window.renderMoney({accounts:[{id:'tr',kind:'account',name:'Trade Republic',status:'ok',"+
            "balance:{currency:'EUR',type:'TR_AVAILABLE',cents:50000},transactions:["+
            "{localId:'tr_sample_01',title:'Piano Cedro',date:todayISO(),currency:'EUR',cents:-12345}]}]});"+
            "if(privateMode)$('eye').click();return true";
        check("true".equals(js(sample)),"synthetic Trade Republic debit");
        click("openLedger");
        String single="document.querySelectorAll('#movements .tx').length===1 && $('period').textContent===L('1 movimento')";
        String row="document.querySelector('#movements .tx')";
        String amount=row+".querySelector('.cash').textContent.replace(/\\s/g,'')";
        String value="number.format(123.45)+'€'";
        until("!filter && !privateMode && "+single);
        js(row+".click();return true");
        click("categoryEdit");
        categoryButton("#categoryList [data-category]","category",SHOPPING+".id");
        click("categorySave");
        String category="document.querySelector('#movements .tx .category')?.textContent==="+SHOPPING+".name";
        until("!pendingWallet && $('backdrop').hidden && "+category);
        js(row+".click();return true");
        click("investLink");
        until("$('investReview') && !$('investRepeat').checked");
        click("investConfirm");
        until("!pendingWallet && $('backdrop').hidden && ['tr','invest'].every(id=>"+
            "accounts.find(a=>a.id===id)?.transactions.some(t=>t.investment && t.localId==='tr_sample_01'))");

        step("Investment transfer, neutral aggregate row and two signed account views");
        String neutral=single+" && "+amount+"==="+value+" && !document.querySelector('#movements .tx .cash.positive')";
        check("true".equals(js("return !filter && "+neutral)),"one unsigned investment transfer in all accounts");
        js("$('query').value='Cedro';$('query').dispatchEvent(new Event('input'));return true");
        check("true".equals(js("return "+neutral)),"one transfer in search results");
        js("$('query').value='';$('query').dispatchEvent(new Event('input'));return true");
        ledgerAccount("tr");
        check("true".equals(js("return "+single+" && "+amount+"==='−'+"+value)),"signed bank debit");
        ledgerAccount("invest");
        check("true".equals(js("return "+single+" && "+amount+"==='+'+"+value)),"signed portfolio credit");
        ledgerAccount("");
        check("true".equals(js("return "+neutral)),"neutral after clearing filter");
        js(row+".click();return true");
        until("$('investReview') && $('investUnlink')");
        click("investUnlink");
        until("!pendingWallet && $('backdrop').hidden && "+single+" && "+category);
        check("true".equals(js("return "+amount+"==='−'+"+value)),"original debit restored");
        js(row+".click();return true");
        until("$('categoryValue')?.dataset.source==='manual' && $('investLink') && !$('investUnlink')");
        click("close");
    }

    // Le etichette delle categorie create dal titolare restano nella lingua originale.
    private static final String GROUPS="Categories.listFor(walletData).filter(c=>c.id!=='transfer')";
    private static final String DINING=GROUPS+".find(c=>['Ristorante',L('Ristorante')].includes(c.name))";
    private static final String SHOPPING="("+GROUPS+".find(c=>['Spesa',L('Spesa')].includes(c.name)) || "+
        GROUPS+".find(c=>c.id!=='income' && c.id!=="+DINING+".id))";
    private static final String EXAMPLE=".options.find(o=>o.name==='Menu Cedro')";
    private static final String ASSIGNMENT="walletData.categories.items['b:tr:tr_sample_01']";

    private void defaultCatalogChecks() throws Exception {
        step("First run, default catalog and restaurant as a main category");
        check("true".equals(js("const groups="+GROUPS+",dining="+DINING+";"+
            "const restaurant=n=>['Ristorante',L('Ristorante')].includes(n);"+
            "const shop=n=>['Spesa',L('Spesa')].includes(n);"+
            "return !!dining && groups.filter(c=>restaurant(c.name)).length===1 && "+
            "!groups.some(c=>c.options.some(o=>(restaurant(o.name)||restaurant(o.leaf)) && "+
            "(shop(c.name) || o.under && c.options.some(p=>p.id===o.under && shop(p.name)))))")),
            "restaurant should be a main category, outside shopping");
    }

    private void categoryButton(String selector,String field,String value) throws Exception {
        String button="Array.from(document.querySelectorAll("+JSONObject.quote(selector)+"))"+
                ".find(b=>b.dataset."+field+"==="+value+")";
        until(button);
        check("true".equals(js(button+".click();return true")),"select "+selector);
    }

    private void selectOption(String id,String value) throws Exception {
        String field="$('"+id+"')";
        until(field+" && Array.from("+field+".options).some(o=>o.value==="+value+")");
        check("true".equals(js("const node="+field+";node.value="+value+";"+
            "node.dispatchEvent(new Event('change',{bubbles:true}));return true")),"select "+id);
    }

    private void openCategory(String category) throws Exception {
        click("catalog");
        categoryButton("#catalogRows .catalogRow","id",category+".id");
        until("$('catalogSubs') && $('catalogPanel').parentId==="+category+".id");
    }

    private void leaveCatalog() throws Exception {
        if("true".equals(js("return !!$('catalogBack')"))) click("catalogBack");
        if("true".equals(js("return !$('backdrop').hidden"))) click("close");
        until("$('backdrop').hidden");
    }

    private void moveCategory(String source,String target,boolean merge) throws Exception {
        openCategory(source);
        categoryButton("#catalogSubs .catalogSub","id",source+EXAMPLE+".id");
        click("catalogMove");
        until("$('catalogMoveConfirm').disabled && $('catalogMoveKeep').getAttribute('aria-pressed')==='true'");
        selectOption("catalogMoveTarget",target+".id");
        click(merge?"catalogMoveMerge":"catalogMoveKeep");
        String buttonText=merge?"Unisci alla categoria":"Sposta sottocategoria";
        until("$('catalogMoveConfirm').textContent===L("+JSONObject.quote(buttonText)+") && "+
              "!$('catalogMovePreview').hidden && $('catalogMovePreview').textContent==="+target+".name"+
              (merge?"":"+' › Menu Cedro'"));
        click("catalogMoveConfirm");
        until("!pendingWallet && !"+source+EXAMPLE+" && "+ASSIGNMENT+".id==="+target+".id");
        if(merge)until("!"+target+EXAMPLE+" && "+ASSIGNMENT+".sub===''");
        else until(target+EXAMPLE+".id==="+ASSIGNMENT+".sub");
        leaveCatalog();
    }

    private void restartForCatalog() throws Exception {
        runOnMainSync(()->activity.finish());waitForIdleSync();
        launch();
        until("walletData && bankLoaded && $('backdrop').hidden && $('walletIssue').hidden");
    }

    private void categoryMoveChecks() throws Exception {
        step("Assign the simulated debit to a new subcategory");
        click("returnHome");
        openCategory(DINING);
        click("catalogAddSub");
        until("$('catalogName')");
        js("$('catalogName').value='Menu Cedro';return true");
        click("catalogSave");
        until("!pendingWallet && "+DINING+EXAMPLE);
        leaveCatalog();
        click("openLedger");
        until("document.querySelectorAll('#movements .tx').length===1");
        js("document.querySelector('#movements .tx').click();return true");
        click("categoryEdit");
        categoryButton("#categoryList [data-category]","category",DINING+".id");
        selectOption("categorySub",DINING+EXAMPLE+".id");
        click("categorySave");
        until("!pendingWallet && $('backdrop').hidden && "+ASSIGNMENT+".id==="+DINING+".id && "+
              ASSIGNMENT+".sub==="+DINING+EXAMPLE+".id");
        click("returnHome");

        step("Move a subcategory and keep its assigned debit after reopening");
        moveCategory(DINING,SHOPPING,false);
        restartForCatalog();
        until("!"+DINING+EXAMPLE+" && "+ASSIGNMENT+".id==="+SHOPPING+".id && "+
              ASSIGNMENT+".sub==="+SHOPPING+EXAMPLE+".id");

        step("Merge a subcategory into its destination category and reopen");
        moveCategory(SHOPPING,DINING,true);
        restartForCatalog();
        until("!"+SHOPPING+EXAMPLE+" && !"+DINING+EXAMPLE+" && "+
              ASSIGNMENT+".id==="+DINING+".id && "+ASSIGNMENT+".sub===''");
    }

    private void categoryUpgradeChecks() throws Exception {
        step("One-time upgrade of a categorized, encrypted archive");
        Context context=getTargetContext();
        check("it.finmate.checks".equals(context.getPackageName()),"isolated test package");
        String model=js("const saved=CategoryDefaults.fresh();"+
            "saved.categories.catalog=saved.categories.catalog.filter(o=>o.parent!=='food'||o.id!=='Ristorante');"+
            "saved.categories.catalog.unshift({parent:'food',id:'Ristorante',name:'Ristorante',archived:false,icon:'restaurant',color:'#FF4100'});"+
            "const m=Manual.create(saved,'Prova locale',1700);"+
            "return Categories.assign(m,'tr',{localId:'esempio',title:'Trattoria',cents:-1000,currency:'EUR'},'food','Ristorante',true)");
        JSONObject old=new JSONObject(model);
        runOnMainSync(()->activity.finish());waitForIdleSync();
        Snapshot.save(context,new java.io.ByteArrayInputStream(old.toString().getBytes("UTF-8")),true);
        java.io.File dir=context.getExternalFilesDir(null);
        java.io.File request=new java.io.File(dir,"finmate-restaurant.request");
        check(request.createNewFile(),"new catalog request");
        launch();
        until("walletData && bankLoaded && !pendingWallet && $('walletIssue').hidden && "+
            "walletData.categories.items['b:tr:esempio'].id==='c5' && !Categories.validChoice(walletData,'food','Ristorante')");
        check(!request.exists() && new java.io.File(dir,"finmate-categories.result").length()==6,"upgrade confirmed");
        restartForCatalog();
        until("walletData.opening.w1===1700 && walletData.categories.items['b:tr:esempio'].sub==='' && "+
            "walletData.categories.items['b:tr:esempio'].id==='c5' && Object.values(walletData.categories.rules)[0].id==='c5'");
    }

    // Le aspettative sono calcolate prima dei gesti, senza usare il riordino dell'app.
    private void catalogOrderChecks() throws Exception {
        step("Reorder main categories with touch");
        String assignments="const c=walletData.categories;return [c.items,c.rules].map(values=>"+
            "Object.keys(values).sort().map(k=>[k,values[k].id,values[k].sub]))";
        String original=js(assignments);
        JSONArray groups=new JSONArray(js("return "+GROUPS+".map(c=>c.id)"));
        String first=groups.getString(0),second=groups.getString(1);
        groups.put(0,second);groups.put(1,first);
        String mainOrder="JSON.stringify(Array.from(document.querySelectorAll('#catalogRows .catalogRow'),"+
            "r=>r.dataset.id))===JSON.stringify("+groups+")";
        click("catalog");
        touch("#catalogGrip-"+first,"#catalogGrip-"+second);
        until("!pendingWallet && "+mainOrder);

        step("Drag a subcategory and keep its descendants together");
        // Preferisci due rami adiacenti e corti, con almeno due figli nel primo.
        JSONObject plan=new JSONObject(js("const choices=[];for(const c of "+GROUPS+"){"+
            "const rows=c.options.filter(o=>!o.under).map(p=>[p.id,...c.options.filter(o=>o.under===p.id).map(o=>o.id)]);"+
            "for(let i=0;i<rows.length-1;i++){const a=rows[i],b=rows[i+1];if(a.length<3)continue;"+
            "const swapped=rows.slice();swapped.splice(i,2,b,a);"+
            "const end=swapped.flat();end.splice(end.indexOf(a[0])+1,2,a[2],a[1]);"+
            "choices.push({id:c.id,from:encodeURIComponent(a[0]),to:encodeURIComponent(b[0]),"+
            "child:encodeURIComponent(a[1]),before:rows.flat(),after:swapped.flat(),"+
            "end,size:Math.max(a.length,b.length),offset:i});}}"+
            "return choices.sort((a,b)=>a.size-b.size || a.offset-b.offset)[0]"));
        String category=JSONObject.quote(plan.getString("id"));
        String subs="JSON.stringify(Array.from(document.querySelectorAll('#catalogSubs .catalogSub'),r=>r.dataset.id))";
        String ordered=subs+"===JSON.stringify("+plan.getJSONArray("end")+")";
        categoryButton("#catalogRows .catalogRow","id",category);
        until(subs+"===JSON.stringify("+plan.getJSONArray("before")+")");
        touch("[id="+JSONObject.quote("catalogGrip-"+plan.getString("from"))+"]",
              "[id="+JSONObject.quote("catalogGrip-"+plan.getString("to"))+"]");
        until("!pendingWallet && "+subs+"===JSON.stringify("+plan.getJSONArray("after")+")");

        step("Reorder sibling leaves with the grip controls");
        String child=plan.getString("child"),down="catalogDown-"+child;
        touch("[id="+JSONObject.quote("catalogGrip-"+child)+"]",null);
        until("$("+JSONObject.quote(down)+").getClientRects().length>0");
        click(down);
        until("!pendingWallet && "+ordered);
        leaveCatalog();
        check(original.equals(js(assignments)),"reordering changed a category assignment or rule");

        step("Check saved order after restart and in the transaction category picker");
        restartForCatalog();
        check(original.equals(js(assignments)),"saved category choices changed after restart");
        click("catalog");
        until(mainOrder);
        categoryButton("#catalogRows .catalogRow","id",category);
        until(ordered);
        leaveCatalog();
        // La voce categorizzata nel controllo precedente è simulata anche qui.
        check("true".equals(js("window.renderMoney({accounts:[{id:'tr',kind:'account',name:'Trade Republic',"+
            "status:'ok',balance:{currency:'EUR',type:'TR_AVAILABLE',cents:10000},transactions:["+
            "{localId:'esempio',title:'Trattoria',date:todayISO(),currency:'EUR',cents:-1000}]}]});return true")),
            "restore categorized sample");
        click("openLedger");
        until("document.querySelectorAll('#movements .tx').length===1");
        js("document.querySelector('#movements .tx').click();return true");
        until("$('categoryValue')?.dataset.source==='manual'");
        click("categoryEdit");
        until("JSON.stringify(Array.from(document.querySelectorAll('#categoryList [data-category]'),"+
            "b=>b.dataset.category).filter(id=>id!=='investment'))===JSON.stringify("+groups+")");
        categoryButton("#categoryList [data-category]","category",category);
        until("JSON.stringify(Array.from($('categorySub').options,o=>o.value).filter(Boolean))==="+
            "JSON.stringify("+plan.getJSONArray("end")+")");
        click("close");
        check(original.equals(js(assignments)),"opening the picker changed category choices");
    }

    private void saveInvestmentAmount(String input,String save,int cents) throws Exception {
        until("$('"+input+"') && !pendingWallet");
        check("true".equals(js("const field=$('"+input+"');"+
            "field.value=("+cents+"/100).toFixed(2).replace('.',decimalMark);"+
            "field.dispatchEvent(new Event('input',{bubbles:true}));return true")),"fill "+input);
        click(save);
    }

    private void investmentValueChecks() throws Exception {
        step("Trade Republic, opening capital and today's absolute market value");
        until("$('backdrop').hidden && !$('ledger').hidden && !Mobile.demo() && !pendingWallet");
        click("returnHome");
        String balance="accounts.find(a=>a.id==='invest')?.balance.cents";
        check("true".equals(js("if(privateMode)$('eye').click();showTradePlan();return !!$('tradePlan')")),
            "open investments on the simulated TR account");
        click("investStartEmpty");
        until("!pendingWallet && "+balance+"===0 && $('investEditOpening') && $('investEditValue')");
        click("investEditOpening");
        saveInvestmentAmount("investOpening","investOpeningSave",10000);
        until("!pendingWallet && "+balance+"===10000");
        click("investEditValue");
        until("$('investDate').value===todayISO() && inputCents($('investValue').value)===10000");
        saveInvestmentAmount("investValue","investSave",11000);
        until("!pendingWallet && "+balance+"===11000");

        step("A new same-day TR debit adds to the latest valuation exactly once");
        // Conserva l'addebito sintetico già categorizzato. Solo quello nuovo finanzia i titoli.
        String snapshot=js("const tr=bankAccounts.find(a=>a.id==='tr');"+
            "if(tr.transactions.length!==1 || tr.transactions[0].localId!=='esempio')return false;"+
            "const debit={localId:'tr_sample_02',title:'Piano Cedro',date:todayISO(),currency:'EUR',cents:-1000};"+
            "return {accounts:[{...tr,balance:{...tr.balance,cents:tr.balance.cents-1000},"+
            "transactions:[debit,...tr.transactions]}]}");
        String replay="window.renderMoney("+new JSONObject(snapshot)+");";
        check("true".equals(js(replay+"return "+balance+"===11000")),"unconfirmed debit leaves investments unchanged");
        check("true".equals(js("const debit=accounts.find(a=>a.id==='tr').transactions.find(t=>t.localId==='tr_sample_02');"+
            "persist(Investments.set(walletData,accounts,debit,true),'Test');return !!pendingWallet")),
            "confirm the new investment");
        String singleCredit="accounts.find(a=>a.id==='invest').transactions.filter(t=>t.investment && "+
            "t.localId==='tr_sample_02' && t.cents===1000).length===1";
        until("!pendingWallet && "+balance+"===12000 && "+singleCredit);

        step("Replace today's value and replay the identical bank snapshot after restart");
        click("investEditValue");
        until("$('investDate').value===todayISO() && inputCents($('investValue').value)===12000");
        saveInvestmentAmount("investValue","investSave",11500);
        String settled="!pendingWallet && "+balance+"===11500 && "+singleCredit;
        until(settled);
        check("true".equals(js(replay+"return "+settled)),"refresh must not add the credit again");
        restartForCatalog();
        check("true".equals(js(replay+"const saved=readWallet(JSON.stringify(walletData));"+
            "return saved.opening.invest===10000 && saved.investments.marks.length===1 && "+
            "saved.investments.marks[0].cents===11500 && saved.opening.w1===1700 && "+
            "saved.categories.items['b:tr:esempio'].id==='c5' && "+settled)),
            "valid saved archive and a single credit already included in the replacement valuation");
    }

    private void interfaceChecks() throws Exception {
        step("First run on an empty phone");
        launch();
        until("walletData && bankLoaded && $('mobileStart')");
        defaultCatalogChecks();
        until("bankAccounts.length===0 && accounts.length===1 && accounts[0].id==='cash' && accounts[0].balance.cents===0");
        until("document.querySelector('.sheet').scrollWidth<=window.innerWidth+1");
        click("mobileStart");
        until("$('mobileRedirect')?.textContent==='https://finmate.invalid/auth_redirect'");
        until("document.querySelector('.sheet').scrollWidth<=window.innerWidth+1");
        click("mobileContinue");
        until("$('mobileAppId')");
        click("close");
        click("sync");
        click("mobileSkip");
        until("$('backdrop').hidden");
        click("sync");
        step("Demo bank and two accounts");
        click("mobileDemo");
        click("mobileBank-0");
        click("mobileChoice-0");click("mobileChoice-1");click("mobileSelect");
        until("bankAccounts.length===2 && bankAccounts.every(a=>a.status==='ok' && a.balance && a.transactions.length)");
        until("accounts.reduce((s,a)=>s+a.balance.cents,0)===205040");
        until("!$('mobileBanner').hidden && document.querySelectorAll('.mobileAccount').length===2");
        step("Second institution, pause and renewal");
        click("mobileAdd"); click("mobileBank-1");click("mobileChoice-0");click("mobileSelect");
        until("bankAccounts.length===3 && accounts.reduce((s,a)=>s+a.balance.cents,0)===226550");
        String id=new org.json.JSONTokener(js("return bankAccounts[0].id")).nextValue().toString();
        click("mobileDisconnect-"+id);click("mobileConfirmDisconnect-"+id);
        until("bankAccounts[0].status==='unlinked' && bankAccounts[0].transactions.length===2");
        click("mobileAuth-"+id);click("mobileChoice-0");click("mobileSelect");
        until("bankAccounts[0].id==='"+id+"' && bankAccounts.length===3 && bankAccounts[0].status==='ok' && bankAccounts[0].transactions.length===2");
        click("close"); click("manageWallets");
        until("$('walletPanel') && document.querySelectorAll('#accounts .walletRow').length===3");
        until("document.querySelector('.sheet').scrollWidth<=window.innerWidth+1");
        click("close");click("openLedger");
        until("!$('ledger').hidden");
        step("Restart and exit demo");
        runOnMainSync(()->activity.finish());waitForIdleSync();
        launch();
        until("bankLoaded && walletData && bankAccounts.length===3 && $('backdrop').hidden");
        click("sync");click("mobileExit");click("mobileConfirmExit");
        until("!Mobile.demo() && bankAccounts.length===0 && accounts.length===1 && $('mobileStart')");
        check(MobileSync.read(getTargetContext()).getJSONObject("phone").length()==0,"demo exit");
        walletOrderChecks();
        investmentLedgerChecks();
        categoryMoveChecks();
        categoryUpgradeChecks();
        catalogOrderChecks();
        investmentValueChecks();
        runOnMainSync(()->activity.finish());
    }
    @Override public void onStart(){
        Bundle out=new Bundle();
        try {
            check("it.finmate.checks".equals(getTargetContext().getPackageName()),"package");
            nativeChecks();interfaceChecks();
            out.putString("stream","PASS FinMate\n");finish(-1,out);
        } catch(Throwable e){
            StringBuilder message=new StringBuilder("FAIL "+phase+": "+e+"\n");
            for(StackTraceElement line:e.getStackTrace())if(line.getClassName().startsWith("it.finmate"))message.append(line).append("\n");
            out.putString("stream",message.toString());finish(1,out);
        }
    }
}
