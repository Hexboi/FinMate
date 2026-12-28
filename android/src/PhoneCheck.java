package it.finmate.core;

import android.app.KeyguardManager;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.BatteryManager;
import android.os.PowerManager;
import org.json.JSONObject;

// Prova singola della sandbox. Non altera la periodicità del lavoro giornaliero.
final class PhoneCheck {
    static final int JOB=2102;

    private static boolean hasUid(JSONObject a){
        return a.opt("uid") instanceof String && !a.optString("uid").trim().isEmpty();
    }

    static boolean fresh(JSONObject old,JSONObject a,long now){
        long previous=AisFlow.time(old.optString("updatedAt"));
        return hasUid(a) && a.opt("uid").equals(old.opt("uid")) && "ok".equals(a.opt("status"))
                && previous>0 && previous<now && AisFlow.time(a.optString("updatedAt"))==now;
    }

    static boolean ready(JSONObject root,long now) throws Exception {
        if(!"sandbox".equals(root.opt("mode")) || !root.optBoolean("auto"))return false;
        JSONObject s=root.getJSONObject("sandbox"), pending=s.optJSONObject("pending");
        if(pending!=null && pending.optLong("expires")>now)return false;
        for(String id:AisFlow.IDS){
            JSONObject a=s.optJSONObject(id);
            if(a==null || !hasUid(a) || !"ok".equals(a.opt("status")) || a.optLong("blockedUntil")>now
                    || AisFlow.time(a.optString("validUntil"))<=now)return false;
        }
        return true;
    }

    static void arm(Context c,JSONObject root,long now) throws Exception {
        AisFlow.require(MobileSync.preview(c) && ready(root,now));
        JobInfo job=new JobInfo.Builder(JOB,new ComponentName(c,MobileJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setMinimumLatency(40000).setOverrideDeadline(80000)
                .setBackoffCriteria(30000,JobInfo.BACKOFF_POLICY_LINEAR).build();
        AisFlow.require(c.getSystemService(JobScheduler.class).schedule(job)==JobScheduler.RESULT_SUCCESS);
        root.put("trial",new JSONObject().put("armedAt",AisFlow.iso(now)).put("status","waiting"));
    }

    static JSONObject conditions(Context c) throws Exception {
        Intent b=c.registerReceiver(null,new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        ConnectivityManager cm=c.getSystemService(ConnectivityManager.class);
        NetworkCapabilities net=cm.getNetworkCapabilities(cm.getActiveNetwork());
        String type="other";
        if(net!=null && net.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
                && net.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)){
            if(net.hasTransport(NetworkCapabilities.TRANSPORT_WIFI))type="wifi";
            else if(net.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR))type="mobile";
        }
        return new JSONObject().put("at",AisFlow.iso(System.currentTimeMillis())).put("network",type)
                .put("battery",b!=null && b.getIntExtra(BatteryManager.EXTRA_PLUGGED,-1)==0)
                .put("locked",c.getSystemService(KeyguardManager.class).isDeviceLocked())
                .put("screenOff",!c.getSystemService(PowerManager.class).isInteractive());
    }

    static boolean detached(JSONObject at){
        return at.optBoolean("battery") && at.optBoolean("locked") && at.optBoolean("screenOff")
                && ("wifi".equals(at.opt("network")) || "mobile".equals(at.opt("network")));
    }

    static boolean run(Context c,JSONObject root) throws Exception {
        JSONObject proof=root.optJSONObject("trial");
        if(!MobileSync.preview(c) || proof==null || !"waiting".equals(proof.opt("status")))return false;
        long now=System.currentTimeMillis(), age=now-AisFlow.time(proof.getString("armedAt"));
        JSONObject start=conditions(c);
        proof.put("start",start);
        if(age<0 || age>600000 || Thread.currentThread().isInterrupted() || !ready(root,now))proof.put("status","stopped");
        else if(!detached(start)){
            MobileSync.save(c,root);
            return true;
        }else{
            JSONObject state=root.getJSONObject("sandbox"), before=new JSONObject(state.toString());
            // Se la rete cade, i saldi restano leggibili e valgono le pause dell'API.
            for(String id:AisFlow.IDS)state.getJSONObject(id).put("nextAt",AisFlow.iso(now));
            boolean ok=MobileSync.refresh(root,false,now);
            JSONObject end=conditions(c);
            for(String id:AisFlow.IDS){
                JSONObject a=state.getJSONObject(id), old=before.getJSONObject(id);
                ok&=fresh(old,a,now);
                if("ok".equals(a.opt("status")) && AisFlow.time(old.optString("nextAt"))>now)
                    a.put("nextAt",old.getString("nextAt"));
            }
            boolean stable=MockCheck.same(before,state);
            ok&=!Thread.currentThread().isInterrupted();
            proof.put("end",end).put("read",ok).put("stable",stable)
                    .put("status",ok && stable && detached(end) && start.get("network").equals(end.get("network"))?"ok":"failed");
        }
        MobileSync.save(c,root);
        c.getContentResolver().notifyChange(SyncProvider.STATUS,null,0);
        return false;
    }
    private PhoneCheck(){}
}
