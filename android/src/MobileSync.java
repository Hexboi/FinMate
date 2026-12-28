package it.finmate.core;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.net.Uri;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

// Un solo scrittore per autorizzazioni, letture interattive e lavoro in background.
final class MobileSync {
    static final ExecutorService IO=Executors.newSingleThreadExecutor();
    static final int JOB=2101;
    static boolean preview(Context c){ return "it.finmate.sandbox".equals(c.getPackageName()); }
    static boolean personal(Context c) {
        return BuildVariant.PERSONAL && ("it.finmate.app".equals(c.getPackageName()) || "it.finmate.checks".equals(c.getPackageName()));
    }
    static boolean pcOnly(Context c) {
        return !personal(c) && !preview(c) && (c.getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_TEST_ONLY) == 0;
    }
    static final class Result {
        JSONObject panel, data;
        String link, copy;
    }
    static JSONObject read(Context c) throws Exception {
        byte[] bytes=Snapshot.load(c,"mobile");
        return bytes==null?new JSONObject():new JSONObject(new String(bytes,StandardCharsets.UTF_8));
    }
    static void save(Context c,JSONObject root) throws Exception {
        Snapshot.save(c,new ByteArrayInputStream(root.toString().getBytes(StandardCharsets.UTF_8)),"mobile");
    }
    private static String mode(JSONObject root){return root.optString("mode","pc");}
    static void schedule(Context c,JSONObject root) throws Exception {
        JobScheduler jobs=c.getSystemService(JobScheduler.class);
        JobInfo existing=jobs.getPendingJob(JOB);
        if(!root.optBoolean("auto") || "pc".equals(mode(root))){
            if(existing!=null)jobs.cancel(JOB);
            jobs.cancel(PhoneCheck.JOB);
            root.remove("trial");
            return;
        }
        int network="demo".equals(mode(root))?JobInfo.NETWORK_TYPE_NONE:JobInfo.NETWORK_TYPE_ANY;
        if(existing!=null && existing.getNetworkType()==network)return;
        JobInfo job=new JobInfo.Builder(JOB,new ComponentName(c,MobileJob.class))
                .setRequiredNetworkType(network).setPeriodic(AisFlow.HOUR).setPersisted(true).build();
        AisFlow.require(jobs.schedule(job)==JobScheduler.RESULT_SUCCESS);
    }
    private static JSONObject panel(Context c,JSONObject root) throws Exception {
        String mode=mode(root);
        JSONObject state=root.optJSONObject(mode);
        JSONObject view=new JSONObject().put("mode",mode).put("auto",root.optBoolean("auto"))
                .put("redirect",AisFlow.REDIRECT).put("configured",root.has("sandbox"));
        JSONArray accounts=new JSONArray();
        if(state!=null){
            if("sandbox".equals(mode)){
                if(AisFlow.HTTPS.equals(state.opt("redirect")))view.put("linkState",SandboxConsent.association(c));
                view.put("trial",root.opt("trial")).put("renewal",root.opt("renewal"))
                        .put("lastJob",root.opt("lastJob"));
            }
            view.put("redirect",state.optString("redirect",AisFlow.REDIRECT));
            JSONObject pending=state.optJSONObject("pending");
            view.put("pending",pending!=null && pending.optLong("expires")>System.currentTimeMillis());
            for(String id:AisFlow.IDS){
                JSONObject a=state.optJSONObject(id);
                if(a==null) continue;
                JSONObject item=new JSONObject(a,new String[]{"status","nextAt","updatedAt","validUntil"});
                JSONArray rows=a.optJSONArray("transactions");
                JSONArray history=a.optJSONArray("history");
                accounts.put(item.put("id",id).put("rows",(rows==null?0:rows.length())+(history==null?0:history.length())));
            }
        }
        return view.put("accounts",accounts);
    }
    private static String setupError, authError;
    static JSONObject report(Context c) throws Exception {
        JSONObject root=read(c), sandbox=root.optJSONObject("sandbox");
        JSONObject pending=sandbox==null?null:sandbox.optJSONObject("pending");
        JSONObject info=panel(c,root);
        if(sandbox!=null && "sandbox".equals(mode(root))){
            int balances=0, matched=0;
            JSONArray accounts=AisLedger.snapshot(sandbox).getJSONArray("accounts");
            for(int i=0;i<accounts.length();i++){
                JSONObject a=accounts.getJSONObject(i);
                if(!a.isNull("balance"))balances++;
                JSONArray rows=a.getJSONArray("transactions");
                for(int j=0;j<rows.length();j++)if("matched".equals(rows.getJSONObject(j).opt("transfer")))matched++;
            }
            info.put("balances",balances).put("matchedRows",matched).put("fixture",MockCheck.same(sandbox,sandbox));
        }
        return info.put("error",authError==null?setupError:authError)
                .put("authHost",pending==null?null:pending.opt("host"));
    }
    static void provision(Context c,String appId) throws Exception {
        AisFlow.require(preview(c));
        JSONObject root=read(c);
        AisFlow.require(!root.has("sandbox"));
        try {
            configure(root,appId);
            save(c,root);
            schedule(c,root);
            setupError=null;
        } catch(AisApi.Failure e) { setupError="HTTP "+e.status+" "+e.code; }
        catch(Exception e){setupError="Configurazione sandbox non verificata";}
        c.getContentResolver().notifyChange(SyncProvider.STATUS,null,0);
    }
    // Solo l'anteprima vuota può riprendere una sessione Mock già autorizzata.
    static void recover(Context c,String reference) throws Exception {
        AisFlow.require(preview(c));
        JSONObject root=read(c);
        AisFlow.require("sandbox".equals(mode(root)));
        JSONObject state=root.getJSONObject("sandbox");
        for(String id:AisFlow.IDS)AisFlow.require(!state.has(id));
        authError=null;
        try {
            AisApi api=new AisApi(state.getString("appId"));
            AisFlow.restore(api,state,reference,System.currentTimeMillis());
            readAuthorized(c,root,state,api,"all",true,false);
            schedule(c,root);
            save(c,root);
        } catch(AisApi.Failure e) { authError="RECOVER "+e.status+" "+e.code; }
        catch(AisFlow.AuthError e) { authError=e.stage; }
        catch(Exception e){ authError="RECOVER_CHECK"; }
        c.getContentResolver().notifyChange(SyncProvider.STATUS,null,0);
    }

    private static int readAuthorized(Context c,JSONObject root,JSONObject state,AisApi api,
            String id,boolean first,boolean interactive) throws Exception {
        boolean all="all".equals(id);
        if(first && all && !state.optBoolean("scheduleChosen"))root.put("auto",true);
        save(c,root);
        int ok=0;
        for(String account:all?AisFlow.IDS:new String[]{id}){
            AisFlow.update(api,state,account,System.currentTimeMillis(),interactive);
            if("ok".equals(state.getJSONObject(account).opt("status")))ok++;
            save(c,root);
        }
        return ok;
    }

    private static void configure(JSONObject root,String appId) throws Exception {
        JSONObject state=root.optJSONObject("sandbox");
        if(state==null)state=new JSONObject().put("appId",appId);
        AisFlow.require(appId.equals(state.getString("appId")));
        state.put("redirect",AisFlow.check(new AisApi(appId)));
        root.put("mode","sandbox").put("sandbox",state).put("auto",false);
    }
    static boolean refresh(JSONObject root,boolean manual,long now) throws Exception {
        String mode=mode(root);
        if("pc".equals(mode) || (!manual && !root.optBoolean("auto")))return false;
        JSONObject state=root.getJSONObject(mode);
        JSONObject pending=state.optJSONObject("pending");
        if(pending!=null && pending.optLong("expires")>now)return false;
        boolean changed=false;
        Exception unavailable=null;
        AisRemote api=null;
        for(String id:AisFlow.IDS){
            JSONObject a=state.optJSONObject(id);
            if(a==null || "expired".equals(a.opt("status")))continue;
            boolean expired=AisFlow.time(a.optString("validUntil"))<=now;
            if(!expired && (a.optLong("blockedUntil")>now || !manual && AisFlow.time(a.optString("nextAt"))>now))continue;
            if("demo".equals(mode))api=new DemoBank(id,now,state);
            else if(!expired){
                if(api==null && unavailable==null){
                    try {
                        api=new AisApi(state.getString("appId"));
                        AisFlow.check(api);
                    }catch(Exception e){unavailable=e;}
                }
                if(unavailable!=null){
                    AisFlow.failed(a,unavailable,now);
                    changed=true;
                    continue;
                }
            }
            changed|=AisFlow.update(api,state,id,now,manual);
        }
        return changed;
    }
    static void stage(Context c,JSONObject bundle) throws Exception {
        AisFlow.require(personal(c));
        PersonalSync.stage(c,bundle);
    }
    static JSONObject personalReport(Context c,JSONObject root) throws Exception {
        AisFlow.require(personal(c));
        JSONObject report=PersonalSync.panel(c,root);
        // Per le letture respinte prima della 2.7.5 sono rimasti solo i dati della lettura precedente.
        JSONObject state=root.optJSONObject("phone"), card=state==null?null:state.optJSONObject("tasca");
        if(card!=null && "validation".equals(card.opt("phase")) && !card.has("detail")){
            boolean undated=false, refMissing=false, boundary=false, repeated=false, generic=false;
            java.util.Set<String> references=new java.util.HashSet<>();
            long at=AisFlow.time(card.optString("lastAutomaticAt"));
            String first=AisFlow.day(at-29*AisFlow.DAY);
            JSONArray rows=card.optJSONArray("transactions");
            for(int i=0;rows!=null && i<rows.length();i++){
                JSONObject row=rows.getJSONObject(i);
                undated|=row.isNull("date");
                refMissing|=row.isNull("refHash");
                repeated|=!row.isNull("refHash") && !references.add(row.getString("refHash"));
                generic|="Addebito".equals(row.opt("title")) || "Accredito".equals(row.opt("title"));
                boundary|=!row.isNull("date") && row.getString("date").compareTo(first)<0;
            }
            report.put("priorCard",new JSONObject().put("undated",undated)
                    .put("refMissing",refMissing).put("boundary",boundary)
                    .put("repeated",repeated).put("generic",generic)
                    .put("repeatedDetails",AisLedger.repeatedCardDetails(rows)));
        }
        return report;
    }
    static void configurePersonal(Context c,String appId) throws Exception {
        AisFlow.require(personal(c));
        PersonalSync.configure(c,read(c),appId);
        c.getContentResolver().notifyChange(SyncProvider.STATUS,null,0);
    }
    static boolean automatic(Context c,boolean job) throws Exception {
        if(personal(c))return PersonalSync.automatic(c,job);
        JSONObject root=read(c);
        boolean record=job && preview(c) && "sandbox".equals(mode(root));
        JSONObject start=record?PhoneCheck.conditions(c):null;
        long now=System.currentTimeMillis();
        if(!refresh(root,false,now))return false;
        if(record){
            int count=0;
            for(String id:AisFlow.IDS){
                JSONObject a=root.getJSONObject("sandbox").optJSONObject(id);
                if(a!=null && "ok".equals(a.opt("status")) && AisFlow.time(a.optString("updatedAt"))==now)count++;
            }
            root.put("lastJob",new JSONObject().put("start",start).put("end",PhoneCheck.conditions(c)).put("read",count));
        }
        save(c,root);
        c.getContentResolver().notifyChange(SyncProvider.STATUS,null,0);
        return true;
    }

    static Result run(Context c,JSONObject command,Uri callback) throws Exception {
        if(personal(c))return PersonalSync.run(c,command,callback);
        Result result=new Result();
        JSONObject root=read(c);
        String action=command.optString("action","status");
        long now=System.currentTimeMillis();
        String key=null, message=null, phase="RETURN";
        JSONObject state=root.optJSONObject("sandbox");
        try {
            boolean write=false;
            switch(action){
            case "resume":
                JSONObject proof=root.optJSONObject("trial");
                if(proof!=null && "waiting".equals(proof.opt("status"))
                        && (now-AisFlow.time(proof.optString("armedAt"))>600000
                        || c.getSystemService(JobScheduler.class).getPendingJob(PhoneCheck.JOB)==null)){
                    proof.put("status","stopped");
                    save(c,root);
                }
                schedule(c,root);
                break;
            case "status": break;
            case "pc":
                root.put("mode","pc").put("auto",false);
                write=true;
                break;
            case "demo":
                root.put("mode","demo").put("auto",false);
                if(!root.has("demo")){
                    JSONObject demo=new JSONObject();
                    DemoBank.seed(demo,now);
                    root.put("demo",demo);
                    refresh(root,true,now);
                }
                write=true;
                break;
            case "key":
            case "copy":
                key=AisApi.publicKeyPem();
                if("copy".equals(action))result.copy=key;
                break;
            case "sandbox":
                configure(root,command.has("appId")?command.getString("appId"):root.getJSONObject("sandbox").getString("appId"));
                setupError=null;
                write=true;
                message="Sandbox verificata. Autorizza i tre conti fittizi insieme.";
                break;
            case "schedule":
                AisFlow.require(!"pc".equals(mode(root)));
                root.put("auto",command.getBoolean("enabled"));
                if("sandbox".equals(mode(root)))state.put("scheduleChosen",true);
                write=true;
                break;
            case "trial":
                PhoneCheck.arm(c,root,now);
                write=true;
                break;
            case "refresh":
                write=refresh(root,true,now);
                if(!write)message="Nessun conto disponibile per la lettura. Controlla consensi e orari.";
                break;
            case "auth":
            case "cancel":
            case "callback":
                AisFlow.require("sandbox".equals(mode(root)) && state!=null);
                AisApi api=new AisApi(state.getString("appId"));
                authError=null;
                if("cancel".equals(action)) state.remove("pending");
                else if("auth".equals(action)) {
                    String link=AisFlow.start(api,state,command.getString("id"),now);
                    try { save(c,root); }
                    catch(Exception failure){
                        throw new AisFlow.AuthError("AUTH_SAVE","Impossibile salvare la richiesta sul telefono. Verifica lo spazio disponibile.");
                    }
                    result.link=link;
                    break;
                } else {
                    JSONObject claim;
                    try { claim=AisFlow.consume(state,callback,now); }
                    catch(AisFlow.AuthError denied){save(c,root);throw denied;}
                    phase="CHECK";
                    AisFlow.check(api);
                    save(c,root); // Il codice non può essere scambiato due volte.
                    phase="SESSION";
                    boolean first=!state.has("bcc") && !state.has("tr") && !state.has("tasca");
                    JSONObject old=!first && "all".equals(claim.opt("id"))?new JSONObject(state.toString()):null;
                    AisFlow.exchange(api,state,claim,now);
                    root.remove("trial");
                    root.remove("renewal");
                    root.remove("lastJob");
                    phase="READ";
                    String id=claim.getString("id");
                    int ok=readAuthorized(c,root,state,api,id,first,true);
                    if(old!=null)root.put("renewal",new JSONObject().put("at",AisFlow.iso(now))
                            .put("stable",MockCheck.same(old,state)).put("ok",MockCheck.renewed(old,state)));
                    message="all".equals(id)?"Autorizzazione completata. Conti aggiornati "+ok+" su 3.":"Profilo di prova autorizzato.";
                }
                write=true;
                break;
            default: AisFlow.require(false);
            }
            if(write){
                schedule(c,root);
                save(c,root);
            }
        } catch(Exception e){
            root=read(c);
            schedule(c,root);
            if(e instanceof AisFlow.AuthError) {
                authError=((AisFlow.AuthError)e).stage;
                message=e.getMessage();
            } else if(e instanceof AisApi.Failure) {
                AisApi.Failure f=(AisApi.Failure)e;
                message=f.status==0?"Verifica rete e chiave sul telefono.":"Sandbox non disponibile (HTTP "+f.status+").";
                if("auth".equals(action))authError="AUTH_API "+f.status+" "+f.code;
                if("callback".equals(action)){
                    authError=phase+" "+f.status+" "+f.code;
                    if("SESSION".equals(phase))message="Il simulatore non ha accettato il codice. Avvia un nuovo consenso.";
                }
            } else if("auth".equals(action)){
                authError="AUTH_CONFIG";
                message="Verifica sandbox non riuscita. Controlla che l’app sia attiva e l’indirizzo di ritorno sia registrato.";
            } else if("callback".equals(action)){
                authError=phase;
                message="RETURN".equals(phase)?"Ritorno incompleto o scaduto. Annulla e riprova.":
                        "SESSION".equals(phase)?"Impossibile riconoscere i conti di prova. Verifica i profili autorizzati.":
                        "Verifica o lettura non riuscita. Controlla la rete e riprova.";
            } else message="Operazione non riuscita. Verifica la configurazione di prova.";
        }
        result.panel=panel(c,root).put("message",message).put("publicKey",key);
        if(!"pc".equals(mode(root)))result.data=AisLedger.snapshot(root.getJSONObject(mode(root)));
        else if(preview(c))result.data=new JSONObject();
        return result;
    }
    private MobileSync(){}
}
