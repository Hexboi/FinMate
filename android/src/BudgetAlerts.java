package it.finmate.core;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.time.YearMonth;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

// Gli avvisi restano locali e separati dal registro ripristinabile dei movimenti.
final class BudgetAlerts {
    static final String OPEN="it.finmate.core.OPEN_BUDGET";
    private static final String CHANNEL="budget", FILE="budget-alerts";

    static void fromApp(Activity owner,String message) {
        Context c=owner.getApplicationContext();
        if(Build.VERSION.SDK_INT>=33 && owner.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                !=PackageManager.PERMISSION_GRANTED){
            SharedPreferences prefs=c.getSharedPreferences(CHANNEL,Context.MODE_PRIVATE);
            if(!prefs.getBoolean("asked",false)){
                prefs.edit().putBoolean("asked",true).apply();
                owner.requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},43);
            }
            return;
        }
        try {
            JSONObject data=new JSONObject(message);
            String month=data.getString("month");
            JSONArray ids=data.getJSONArray("over");
            if(ids.length()>0)SyncProvider.IO.execute(()->publish(c,month,ids));
        } catch(Exception ignored) {}
    }

    private static boolean allowed(NotificationManager manager){
        if(!manager.areNotificationsEnabled())return false;
        NotificationChannel channel=manager.getNotificationChannel(CHANNEL);
        return channel==null || channel.getImportance()!=NotificationManager.IMPORTANCE_NONE;
    }

    // Aggiorna il nome del canale senza ricreare le scelte di notifica dell'utente.
    static void refreshChannel(Context c){
        try {
            NotificationManager manager=c.getSystemService(NotificationManager.class);
            NotificationChannel channel=manager.getNotificationChannel(CHANNEL);
            if(channel==null)return;
            String name=FinLocale.text(c,"budget_channel");
            if(!name.equals(channel.getName().toString())){
                channel.setName(name);
                manager.createNotificationChannel(channel);
            }
        } catch(RuntimeException ignored){
            // Le notifiche non devono bloccare l'apertura dell'app.
        }
    }

    // La schermata e il servizio possono osservare lo stesso salvataggio in contemporanea.
    private static synchronized void publish(Context c,String month,JSONArray ids){
        try {
            if(ids.length()==0 || !YearMonth.now().toString().equals(month))return;
            NotificationManager manager=c.getSystemService(NotificationManager.class);
            if(!allowed(manager))return;
            byte[] previous=Snapshot.load(c,FILE);
            JSONObject history=previous==null?new JSONObject():new JSONObject(new String(previous,StandardCharsets.UTF_8));
            JSONObject sent=history.optJSONObject(month);
            if(sent==null)sent=new JSONObject();
            int before=sent.length();
            for(int i=0;i<ids.length();i++){
                String id=ids.getString(i);
                if(id.matches("[a-zA-Z0-9_-]{1,64}"))sent.put(id,true);
            }
            int added=sent.length()-before;
            if(added==0)return;
            history.put(month,sent);
            if(manager.getNotificationChannel(CHANNEL)==null)
                manager.createNotificationChannel(new NotificationChannel(CHANNEL,FinLocale.text(c,"budget_channel"),NotificationManager.IMPORTANCE_DEFAULT));
            Intent intent=new Intent(c,MainActivity.class).setAction(OPEN);
            PendingIntent open=PendingIntent.getActivity(c,0,intent,PendingIntent.FLAG_IMMUTABLE);
            int icon=c.getResources().getIdentifier("monogram","drawable",c.getPackageName());
            int target=c.getResources().getIdentifier("budget_target","drawable",c.getPackageName());
            Notification notification=new Notification.Builder(c,CHANNEL)
                .setColor(0xff086751).setLargeIcon(android.graphics.drawable.Icon.createWithResource(c,target))
                .setSmallIcon(icon).setVisibility(Notification.VISIBILITY_SECRET)
                .setContentTitle(added==1?FinLocale.text(c,"budget_title"):FinLocale.text(c,"budget_count",added))
                .setContentText(FinLocale.text(c,"budget_text"))
                .setOnlyAlertOnce(true).setAutoCancel(true).setContentIntent(open).build();
            manager.notify(month,sent.length(),notification);
            Snapshot.save(c,new ByteArrayInputStream(history.toString().getBytes(StandardCharsets.UTF_8)),FILE);
        } catch(Exception ignored) {
            // Un problema con gli avvisi non deve interrompere un salvataggio o una lettura.
        }
    }

    // Dopo la sincronizzazione usa solo il calcolo locale della pagina Budget, anche a schermo spento.
    static void afterSync(Context c,JSONObject snapshot){
        try {
            if(!allowed(c.getSystemService(NotificationManager.class)))return;
            byte[] bytes=Snapshot.load(c,true);
            if(bytes==null)return;
            JSONObject wallet=new JSONObject(new String(bytes,StandardCharsets.UTF_8));
            JSONObject budgets=wallet.optJSONObject("budgets");
            String month=YearMonth.now().toString();
            if(budgets==null || (!budgets.has("recurring") && !budgets.has(month)))return;
            String page=MainActivity.html(c), start="<script id=\"ledgerCore\">";
            int pos=page.indexOf(start);
            if(pos<0)return;
            String script=page.substring(pos+start.length(),page.indexOf("</script>",pos));
            String expression="(()=>{"+script+"\nreturn syncedBudgetIds("+MainActivity.literal(wallet)+","+
                    MainActivity.literal(snapshot)+".accounts,'"+month+"');})()";
            String result=evaluate(c,expression);
            if(result!=null)publish(c,month,new JSONArray(result));
        } catch(InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch(Exception ignored) {}
    }

    // Il lavoro pianificato resta vivo fino alla risposta. Il thread UI non attende.
    private static String evaluate(Context c,String expression) throws InterruptedException {
        Handler main=new Handler(Looper.getMainLooper());
        CountDownLatch done=new CountDownLatch(1);
        WebView[] view=new WebView[1];
        String[] result=new String[1];
        main.post(()->{
            try {
                WebView web=view[0]=new WebView(c);
                WebSettings settings=web.getSettings();
                settings.setBlockNetworkLoads(true);
                settings.setAllowFileAccess(false);
                settings.setAllowContentAccess(false);
                settings.setJavaScriptEnabled(true);
                web.setWebViewClient(new WebViewClient(){
                    @Override public void onPageFinished(WebView w,String url){
                        if(view[0]!=w)return;
                        w.evaluateJavascript(expression,value->{result[0]=value;done.countDown();});
                    }
                });
                web.loadUrl("about:blank");
            } catch(RuntimeException e) {done.countDown();}
        });
        try {return done.await(10,TimeUnit.SECONDS)?result[0]:null;}
        finally {main.post(()->{if(view[0]!=null){view[0].destroy();view[0]=null;}});}
    }

    private BudgetAlerts(){}
}
