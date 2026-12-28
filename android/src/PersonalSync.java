package it.finmate.core;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.Uri;
import org.json.JSONArray;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.ZoneId;

// MobileSync.IO serializza i comandi UI, i ritorni dal browser e il lavoro pianificato.
final class PersonalSync {
    private PersonalSync() {}
    enum Origin { MANUAL, RESUME, JOB }
    interface Checkpoint { void save(JSONObject root) throws Exception; }
    private static JSONObject catalog;
    private static boolean demoCatalog;
    private static long loadedAt;
    private static boolean phone(JSONObject root){return "phone".equals(root.opt("mode"));}

    // Il pacchetto di test non accetta configurazioni, registri o notifiche dal servizio Windows.
    static void stage(Context c,JSONObject bundle) throws Exception { throw new java.io.IOException(); }

    static void configure(Context c,JSONObject root,String appId) throws Exception {
        AisFlow.require(!root.has("appId") && !root.optBoolean("demo"));
        PersonalAis.check(new AisApi(appId));
        root.put("appId",appId).put("welcomed",true);
        catalog=null;
        MobileSync.save(c,root);
    }

    private static boolean pending(JSONObject state,long now){
        for(String k:new String[]{"pending","choice"}){
            JSONObject p=state.optJSONObject(k);
            if(p!=null && p.optLong("expires")>now)return true;
        }
        return false;
    }

    private static JSONObject read(Context c) throws Exception {
        JSONObject root=MobileSync.read(c);
        if(!root.has("phone")){
            // Un archivio parziale o di una versione diversa non è un primo avvio.
            AisFlow.require(root.length()==0);
            root.put("mode","phone").put("phone",new JSONObject()).put("auto",false);
        }
        AisFlow.require(phone(root));
        JSONObject state=root.getJSONObject("phone");
        for(String id:AisFlow.accountIds(state)){
            JSONObject a=state.getJSONObject(id);
            if(!a.has("bank")){
                a.put("legacyProfile",true).put("bank",PersonalAis.bank(id)).put("kind","tasca".equals(id)?"card":"account");
                a.put("name","tr".equals(id)?"Trade Republic":id.toUpperCase(java.util.Locale.ROOT));
            }
            AisSchedule.initializeAccount(a,System.currentTimeMillis(),ZoneId.systemDefault());
        }
        return root;
    }

    private static AisRemote api(JSONObject root) throws Exception {
        return root.optBoolean("demo")?new IndependentDemo(root.getJSONObject("phone"),System.currentTimeMillis()):
                new AisApi(root.getString("appId"));
    }

    private static boolean healthy(JSONObject item){
        return item.optBoolean("verified") && "ok".equals(item.opt("status"));
    }

    private static boolean freshCatalog(JSONObject root){
        long age=android.os.SystemClock.elapsedRealtime()-loadedAt;
        return catalog!=null && demoCatalog==root.optBoolean("demo") && age>=0 && age<30*60_000;
    }

    private static void loadBanks(JSONObject root,AisRemote source) throws Exception {
        catalog=PersonalAis.catalog(source);
        demoCatalog=root.optBoolean("demo");
        loadedAt=android.os.SystemClock.elapsedRealtime();
    }

    static JSONObject panel(Context c,JSONObject root) throws Exception {
        boolean demo=root.optBoolean("demo");
        JSONObject state=root.getJSONObject("phone");
        long now=System.currentTimeMillis();
        JSONArray accounts=new JSONArray();
        for(String id:AisFlow.accountIds(state)) {
            JSONObject a=state.getJSONObject(id);
            AisSchedule.protect(a,id);
            long common=root.optLong("applicationUntil");
            if(common>now && common>a.optLong("blockedUntil") && a.has("uid") && !"expired".equals(a.opt("status"))){
                // Solo la vista: l'ultima lettura del singolo rapporto rimane intatta.
                a=new JSONObject(a,new String[]{"name","bank","kind","uid","updatedAt","validUntil","verified","nextAt","dailyFrom",
                        "carryUntil","lastAutomaticAt","lastBackgroundAt","lastAttemptAt"});
                a.put("blockedUntil",common).put("phase","application").put("reason","service").put("status","waiting");
            }
            AisSchedule.align(a,now,ZoneId.systemDefault());
            JSONObject view=new JSONObject(a,new String[]{"name","bank","kind","updatedAt","nextAt","validUntil","verified","status",
                    "lastBackgroundAt","lastAutomaticAt","lastAttemptAt","phase","detail","retainedDescriptions"});
            if(a.has("cardReview"))view.put("cardReview",true);
            if(!a.has("uid"))view.put("status","unlinked");
            else if(AisFlow.time(a.optString("validUntil"))<=now)view.put("status","expired");
            else if(phone(root) && common<=now && !pending(state,now) && AisSchedule.retryValidation(a,id,now))
                view.put("retryValidation",true);
            long retry=a.optLong("blockedUntil");
            if(retry>0)view.put("retryAt",AisFlow.iso(retry));
            if(!demo && AisSchedule.allowedAt(a)>now)view.put("manualAt",AisFlow.iso(AisSchedule.allowedAt(a)));
            if("limited".equals(a.opt("status")))view.put("reason","rate");
            else if(a.has("reason"))view.put("reason",a.getString("reason"));
            else if(retry>now || "error".equals(a.opt("status")))view.put("reason","unknown");
            accounts.put(view.put("id",id));
        }
        boolean configured=demo || root.has("appId");
        JSONObject info=new JSONObject().put("mode","phone").put("demo",demo)
                .put("first",!configured && !root.optBoolean("welcomed") && accounts.length()==0)
                .put("configured",configured).put("auto",root.optBoolean("auto") && !demo)
                .put("accounts",accounts).put("pending",state.has("pending") && pending(state,now))
                .put("redirect",PersonalAis.HTTPS).put("linkState",SandboxConsent.association(c));
        if(demo && !freshCatalog(root))loadBanks(root,api(root));
        if(configured && freshCatalog(root)){
            java.util.List<String> names=new java.util.ArrayList<>();
            for(java.util.Iterator<String> it=catalog.keys();it.hasNext();)names.add(it.next());
            java.util.Collections.sort(names,String.CASE_INSENSITIVE_ORDER);
            info.put("banks",new JSONArray(names));
        }
        if(state.has("choice") && pending(state,now)){
            JSONArray options=state.getJSONObject("choice").getJSONArray("items"), views=new JSONArray();
            for(int i=0;i<options.length();i++){
                JSONObject option=options.getJSONObject(i);
                views.put(new JSONObject(option,new String[]{"name","bank","kind"}).put("index",i)
                        .put("existing",option.has("existing")));
            }
            info.put("candidates",views);
        }
        return info;
    }

    // Un controllo dell'applicazione per ciclo. Un tentativo per conto, condiviso
    // fra il servizio in background e il controllo all'apertura.
    static int refresh(JSONObject root,AisRemote api,Clock clock,Origin origin,String target,boolean retryOnly,
                       Checkpoint checkpoint) throws Exception {
        long start=clock.millis();
        boolean manual=origin==Origin.MANUAL;
        if(target!=null)AisFlow.account(target);
        boolean live=phone(root);
        if(!manual && (!live || !root.optBoolean("auto")))return 0;
        JSONObject state=root.getJSONObject("phone");
        if(pending(state,start) || root.optLong("applicationUntil")>start)return 0;
        // Un tentativo generale non deve rileggere i conti sani per un problema su un altro.
        if(manual && target==null)for(String id:AisFlow.accountIds(state)){
            JSONObject item=state.getJSONObject(id);
            if(!healthy(item) || AisFlow.time(item.optString("validUntil"))<=start)retryOnly=true;
        }
        boolean checked=false;
        Exception error=null;
        int reads=0;
        for(String id:AisFlow.accountIds(state)) {
            if(target!=null && !target.equals(id))continue;
            JSONObject a=state.getJSONObject(id);
            if(a.isNull("uid") || "expired".equals(a.opt("status")))continue;
            long now=clock.millis();
            AisSchedule.protect(a,id);
            AisSchedule.align(a,now,clock.getZone());
            boolean expired=AisFlow.time(a.optString("validUntil"))<=now;
            if(!expired && (!live || retryOnly) && healthy(a))continue;
            boolean retry=!expired && live && manual && target!=null && !retryOnly && AisSchedule.retryValidation(a,id,now);
            if(!expired && !retry && !root.optBoolean("demo") && (manual ? AisSchedule.allowedAt(a)>now : !PersonalAis.due(state,id,now)))continue;
            if(retry){
                // Prenota il singolo recupero prima di qualsiasi chiamata, anche in caso di arresto.
                AisSchedule.beginRead(a,id,now,clock.getZone());
                a.put("validationRetried",true);
                checkpoint.save(root);
            }
            if(!manual && !expired){
                AisFlow.require(a.has("dailyFrom"));
                AisSchedule.reserve(a,now,clock.getZone());
                checkpoint.save(root);
            }
            if(!expired && !checked) {
                checked=true;
                try { PersonalAis.check(api); } catch(Exception e) { error=e; }
            }
            if(!expired && error!=null) {
                AisFlow.failed(a,error,now);
                // Solo un limite su /application riguarda le letture di tutti i conti.
                if(error instanceof AisApi.Failure && ("rate".equals(a.opt("reason")) ||
                        ((AisApi.Failure)error).retryAt>now))
                    root.put("applicationUntil",a.getLong("blockedUntil"));
                reads++;
            } else {
                if(retry)a.put("blockedUntil",0); // Solo in memoria, dopo il controllo di /application.
                else if(!expired && !"tr".equals(id)){
                    AisSchedule.beginRead(a,id,now,clock.getZone());
                    checkpoint.save(root);
                }
                // La prenotazione precedente non deve spostare la lettura già autorizzata.
                if(!manual && !expired)a.put("nextAt",AisFlow.iso(now));
                if(!AisFlow.update(api,state,id,now,manual))continue;
                // update sostituisce il conto solo dopo aver verificato saldo e storico.
                JSONObject result=state.getJSONObject(id);
                AisSchedule.protect(result,id);
                if(origin==Origin.JOB && healthy(result))
                    result.put("lastBackgroundAt",result.getString("updatedAt"));
                reads++;
            }
            AisSchedule.align(state.getJSONObject(id),now,clock.getZone());
            if(origin==Origin.JOB && !expired)root.put("lastJob",AisFlow.iso(start));
            // Salva anche la pausa del primo conto prima che il successivo possa interrompersi.
            checkpoint.save(root);
        }
        return reads;
    }

    static boolean automatic(Context c,boolean job) throws Exception {
        JSONObject root=read(c);
        if(root.optBoolean("demo") || !root.has("appId") || !root.optBoolean("auto"))return false;
        // All'apertura senza Internet non consumare l'unico tentativo automatico del giorno.
        ConnectivityManager manager=c.getSystemService(ConnectivityManager.class);
        NetworkCapabilities net=manager.getNetworkCapabilities(manager.getActiveNetwork());
        if(net==null || !net.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED))return false;
        Origin origin=job?Origin.JOB:Origin.RESUME;
        if(refresh(root,new AisApi(root.getString("appId")),Clock.systemDefaultZone(),origin,null,false,
                data->MobileSync.save(c,data))==0)return false;
        MobileSync.save(c,root);
        c.getContentResolver().notifyChange(SyncProvider.STATUS,null,0);
        // Il controllo degli avvisi non deve mai causare un nuovo tentativo bancario.
        try { BudgetAlerts.afterSync(c,AisLedger.snapshot(root.getJSONObject("phone"))); }
        catch(Exception ignored) {}
        return true;
    }

    private static String authorizationMessage(Context c,String stage){
        // Gli errori esterni possono includere un host o una descrizione. Esporre solo testi locali.
        if(stage.startsWith("AUTH_ORIGIN"))return FinLocale.text(c,"auth_origin");
        switch(stage){
            case "NOT_LINKED":return msg(c,"Nessun conto restituito. Verifica Link accounts nel portale e autorizza di nuovo la stessa banca.","No accounts returned. Check Link accounts in the portal and authorize the same bank again.");
            case "NO_EUR":return msg(c,"Nessun conto in euro disponibile per la lettura.","No eligible EUR accounts.");
            case "EMPTY_CATALOG":return msg(c,"Catalogo non disponibile per l’Italia. Verifica la registrazione.","No Italian banks available. Check the registration.");
            case "PENDING": case "AUTH_PENDING": return FinLocale.text(c,"auth_pending");
            case "STALE": return FinLocale.text(c,"auth_stale");
            case "WAIT": return FinLocale.text(c,"auth_wait");
            case "PERSONAL_ACCOUNT": case "PERSONAL_APP": case "AUTH_URL":
            case "AUTH_RETURN": case "AUTH_DENIED": case "AUTH_CODE":
                return FinLocale.text(c,stage.toLowerCase(java.util.Locale.ROOT));
            default: return FinLocale.text(c,"operation_failure");
        }
    }

    private static String msg(Context c,String it,String en){
        return "it".equals(FinLocale.resolved(c))?it:en;
    }

    private static void schedule(Context c,JSONObject root) throws Exception {
        try {
            MobileSync.schedule(c,root);
            MobileSync.save(c,root);
        } catch(Exception e){
            MobileSync.schedule(c,MobileSync.read(c));
            throw e;
        }
    }

    private static void exchange(Context c,JSONObject root,AisRemote source,Uri uri,long now) throws Exception {
        JSONObject state=root.getJSONObject("phone");
        JSONObject claim;
        // Il codice monouso non viene mai persistito, nemmeno se la richiesta fallisce.
        try { claim=PersonalAis.consume(state,uri,now); }
        finally { if(!state.has("pending"))MobileSync.save(c,root); }
        PersonalAis.exchange(source,state,claim,now);
        MobileSync.save(c,root);
    }

    static MobileSync.Result run(Context c,JSONObject cmd,Uri callback) throws Exception {
        MobileSync.Result result=new MobileSync.Result();
        JSONObject root=read(c);
        String action=cmd.optString("action","status"), message=null;
        long now=System.currentTimeMillis();
        JSONObject state=root.getJSONObject("phone");
        boolean demo=root.optBoolean("demo");
        try {
            for(String key:new String[]{"pending","choice"}){
                JSONObject p=state.optJSONObject(key);
                if(p!=null && p.optLong("expires")<=now){
                    state.remove(key);
                    message=msg(c,"Richiesta scaduta. Riprova il collegamento.","Request expired. Please reconnect.");
                    MobileSync.save(c,root);
                }
            }
            if(pending(state,now) && !("cancel".equals(action)||"callback".equals(action)
                    || "status".equals(action)||"resume".equals(action)||"select".equals(action)))
                throw new AisFlow.AuthError("PENDING","Concludi o annulla la richiesta in corso.");
            switch(action) {
                case "resume": MobileSync.schedule(c,root); break;
                case "status": break;
                case "skip":
                    MobileSync.save(c,root.put("welcomed",true));
                    break;
                case "demo":
                    AisFlow.require(!demo && !root.has("appId") && state.length()==0);
                    root.put("demo",true).put("welcomed",true).put("auto",false);
                    state.put("demoAnchor",now);
                    loadBanks(root,api(root));
                    MobileSync.save(c,root);
                    break;
                case "exitDemo":
                    AisFlow.require(demo && !root.has("appId"));
                    root=new JSONObject().put("mode","phone").put("phone",new JSONObject()).put("auto",false);
                    catalog=null;
                    schedule(c,root);
                    break;
                case "certificate":
                    AisFlow.require(!demo && !root.has("appId"));
                    result.copy=AisApi.prepareIdentity().getString("certificate");
                    message=FinLocale.text(c,"certificate_copied");
                    break;
                case "redirect":
                    result.copy=PersonalAis.HTTPS;
                    message=msg(c,"Indirizzo di ritorno copiato.","Redirect URL copied.");
                    break;
                case "portal":case "portalConsents":
                    AisFlow.require(!demo);
                    result.link="portal".equals(action)?PersonalAis.PORTAL:PersonalAis.CONSENTS;
                    break;
                case "configure":
                    configure(c,root,cmd.getString("appId").trim().toLowerCase(java.util.Locale.ROOT));
                    message=FinLocale.text(c,"application_verified");
                    break;
                case "banks":
                    loadBanks(root,api(root));
                    break;
                case "auth":{
                    if(root.optLong("applicationUntil")>now)throw new AisFlow.AuthError("WAIT","Pausa attiva.");
                    AisRemote source=api(root);
                    String id=cmd.has("id")?cmd.getString("id"):null;
                    String bank=id==null?cmd.getString("bank"):state.getJSONObject(id).getString("bank");
                    if(!freshCatalog(root))loadBanks(root,source);
                    if(!catalog.has(bank))throw new AisFlow.AuthError("EMPTY_CATALOG","Banca non presente.");
                    String url=PersonalAis.start(source,state,bank,id,catalog.getLong(bank),now);
                    if(demo){
                        Uri uri=Uri.parse(PersonalAis.HTTPS+"?state="+state.getJSONObject("pending").getString("state")+"&code=simulated");
                        exchange(c,root,source,uri,now);
                    } else {
                        MobileSync.save(c,root);
                        result.link=url;
                    }
                    break;
                }
                case "cancel":
                    state.remove("pending");
                    state.remove("choice");
                    MobileSync.save(c,root);
                    message=FinLocale.text(c,"cancelled");
                    break;
                case "callback":
                    AisFlow.require(!demo);
                    exchange(c,root,api(root),callback,now);
                    break;
                case "select":{
                    boolean first=AisFlow.accountIds(state).isEmpty();
                    java.util.List<String> ids=PersonalAis.select(state,cmd.getJSONArray("indices"),now);
                    if(first && !demo)root.put("auto",true);
                    for(String id:ids)AisSchedule.initializeAccount(state.getJSONObject(id),now,ZoneId.systemDefault());
                    schedule(c,root);
                    AisRemote source=api(root);
                    int valid=0;
                    for(String id:ids){
                        refresh(root,source,Clock.systemDefaultZone(),Origin.MANUAL,id,false,data->MobileSync.save(c,data));
                        if(healthy(state.getJSONObject(id)))valid++;
                    }
                    message=valid==ids.size()?msg(c,"Lettura completata.","Accounts updated."):
                            msg(c,"Consenso registrato. Controlla lo stato di ciascun conto.","Consent received. Check each account for details.");
                    break;
                }
                case "disconnect":{
                    String id=cmd.getString("id");
                    AisFlow.account(id);
                    JSONObject item=state.getJSONObject(id);
                    for(String k:new String[]{"uid","sessionId","validUntil","nextAt","reason","phase","detail"})item.remove(k);
                    item.put("status","unlinked").put("verified",false);
                    MobileSync.save(c,root);
                    message=msg(c,"Lettura sospesa. Lo storico è conservato.","Updates paused. History retained.");
                    break;
                }
                case "refresh":
                    if(refresh(root,api(root),Clock.systemDefaultZone(),Origin.MANUAL,
                            cmd.has("id")?cmd.getString("id"):null,false,data->MobileSync.save(c,data))==0)
                        message=FinLocale.text(c,"no_read");
                    break;
                case "schedule":
                    AisFlow.require(!demo && root.has("appId"));
                    schedule(c,root.put("auto",cmd.getBoolean("enabled")));
                    break;
                default: AisFlow.require(false);
            }
        } catch(Exception e) {
            result.link=null;
            root=read(c);
            if(e instanceof AisFlow.AuthError)message=authorizationMessage(c,((AisFlow.AuthError)e).stage);
            else if(e instanceof AisApi.Failure) {
                AisApi.Failure fail=(AisApi.Failure)e;
                message=fail.status>0?FinLocale.text(c,"provider_failure",fail.status):
                        FinLocale.text(c,"network_key");
            } else message=FinLocale.text(c,"operation_failure");
        }
        result.panel=panel(c,root).put("message",message);
        result.data=AisLedger.snapshot(root.getJSONObject("phone"));
        return result;
    }
}
