package it.finmate.core;

import android.app.Activity;
import android.content.Intent;
import java.io.OutputStream;
import java.util.Arrays;
import android.database.ContentObserver;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.net.Uri;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

public final class MainActivity extends Activity {
    private static final String BASE = "https://local.finmate.invalid/";
    private WebView web;
    private boolean ready, loading, openingWallets;
    private boolean importingCatalog; // Solo su SyncProvider.IO.
    private java.io.File migrationFile;
    private AppLock lock;
    private String locale, language;
    private boolean changingLanguage;
    private String pendingReply, pendingLockStatus;
    private Uri selectedFile;
    private int selectedRequest;
    private WebMessagePort edits;
    private final ContentObserver observer = new ContentObserver(new Handler(Looper.getMainLooper())) {
        @Override public void onChange(boolean selfChange) { render(); }
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        FinLocale.migrate(this);
        locale=FinLocale.resolved(this);
        language=FinLocale.language(this);
        BudgetAlerts.refreshChannel(this);
        pcMode=!MobileSync.personal(this);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        FrameLayout root = new FrameLayout(this);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        web = new WebView(this);
        web.setVisibility(View.INVISIBLE);
        web.setEnabled(false);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        web.setBackgroundColor(android.graphics.Color.TRANSPARENT);
        web.setImportantForAutofill(WebView.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        web.setSaveEnabled(false);
        WebSettings settings = web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setJavaScriptEnabled(true);
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onConsoleMessage(ConsoleMessage message) { return true; }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest r) {
                return new WebResourceResponse("text/plain", "UTF-8", new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onPageFinished(WebView w, String url) {
                if (!BASE.equals(url) || ready || isDestroyed()) return;
                ready = true;
                if (lock.accessible()) showData();
            }
        });
        root.addView(web);
        lock = new AppLock(this, root, this::accessChanged);
        setContentView(root);
        getContentResolver().registerContentObserver(SyncProvider.STATUS, false, observer);
        getContentResolver().registerContentObserver(SyncProvider.WIFI, false, pairing);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
    }

    private void accessChanged(String status) {
        if (status != null) pendingLockStatus = status;
        if (!lock.accessible()) {
            stopWifi();
            web.clearFocus();
            web.setEnabled(false);
            web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            web.setVisibility(View.INVISIBLE);
            web.onPause();
            return;
        }
        web.onResume();
        web.setVisibility(View.VISIBLE);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        web.setEnabled(true);
        if (!loading) {
            loading = true;
            try {
                web.loadDataWithBaseURL(BASE, html(this), "text/html", "UTF-8", BASE);
            } catch (IOException e) {
                unavailable();
            }
        } else if (ready) showData();
    }

    private void showData() {
        syncLanguage(false);
        if(changingLanguage)return;
        if (edits == null && !openingWallets) openWallets();
        else if (edits != null) reportLock();
        if (selectedFile != null) processSelectedFile();
        if (pendingReply != null) reply(pendingReply);
        restartWifi();
        if(!receiveReturn())mobile("resume",null);
    }

    private void reportLock() {
        if (!ready || !lock.accessible()) return;
        String state = pendingLockStatus == null ? lock.status() : pendingLockStatus;
        pendingLockStatus = null;
        web.evaluateJavascript("window.lockState(" + JSONObject.quote(state) + ")", null);
    }

    static String html(android.content.Context c) throws IOException {
        try (InputStream input = c.getAssets().open("index.html")) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = input.read(buf)) != -1;) bytes.write(buf, 0, n);
            return bytes.toString("UTF-8").replace("/* app-locale */",
                    "window.FINMATE_LOCALE="+FinLocale.payload(c)+";");
        }
    }

    private WifiSync wifi;
    private boolean foreground, pcMode;
    private int wifiGeneration;
    private volatile String nonce;
    private volatile long requestTime;
    private final ContentObserver pairing = new ContentObserver(new Handler(Looper.getMainLooper())) {
        @Override public void onChange(boolean selfChange) { restartWifi(); }
    };

    private void reportWifi(String value) {
        if (ready && lock.accessible()) web.evaluateJavascript("window.wifiStatus("+JSONObject.quote(value)+")",null);
    }

    private void stopWifi() {
        wifiGeneration++;
        if (wifi != null) wifi.stop();
        wifi=null;
        nonce=null;
    }

    private void restartWifi() {
        stopWifi();
        if (MobileSync.preview(this) || !pcMode || !foreground || !ready || !lock.accessible()) return;
        int generation=wifiGeneration;
        SyncProvider.IO.execute(()->{
            try {
                byte[] raw=Snapshot.load(getApplicationContext(),"pairing");
                JSONObject record=raw==null?new JSONObject():new JSONObject(new String(raw,StandardCharsets.UTF_8));
                String token=record.optString("token");
                boolean paired=token.matches("[0-9a-f]{64}");
                boolean same=paired && record.optString("address").equals(WifiSync.address(getApplicationContext()));
                runOnUiThread(()->{
                    if (generation!=wifiGeneration || !lock.accessible()) return;
                    if (!same) { reportWifi(paired?"offline":"usb"); return; }
                    wifi=new WifiSync(getApplicationContext(),token,new WifiSync.Listener(){
                        private String requested;
                        @Override public String request(){
                            String id=nonce;
                            requested=id;
                            return id!=null && android.os.SystemClock.elapsedRealtime()-requestTime < 90000 ?
                                "refresh "+id : "pull";
                        }
                        @Override public void received(String status){
                            final String responseTo=requested;
                            runOnUiThread(()->{
                                if(generation!=wifiGeneration || (nonce!=null && !nonce.equals(responseTo) && !"offline".equals(status))) return;
                                if (!status.equals("pending") && !status.equals("nochange")) nonce=null;
                                reportWifi(status);
                            });
                        }
                    });
                    reportWifi("waiting");
                    wifi.start(record.optString("address"));
                });
            } catch(Exception e) {
                runOnUiThread(()->{ if(generation==wifiGeneration) reportWifi("offline"); });
            }
        });
    }

    private void wifiCommand(String cmd) {
        if (MobileSync.preview(this) || !pcMode) return;
        if ("wifi:off".equals(cmd)) {
            stopWifi();
            SyncProvider.IO.execute(()->{
                try {
                    Snapshot.save(getApplicationContext(),new ByteArrayInputStream(new byte[]{123,125}),"pairing");
                    runOnUiThread(this::restartWifi);
                } catch(Exception e) { runOnUiThread(()->reportWifi("error")); }
            });
        } else if ("wifi:retry".equals(cmd)) {
            restartWifi();
        } else if ("wifi:refresh".equals(cmd) && foreground && wifi!=null && nonce==null) {
            requestTime=android.os.SystemClock.elapsedRealtime();
            final String next=java.util.UUID.randomUUID().toString().replace("-","");
            nonce=next;
            reportWifi("pending");
            web.postDelayed(()->{
                if(next.equals(nonce)) { nonce=null; reportWifi("timeout"); }
            },90000);
        }
    }

    @Override public void onConfigurationChanged(android.content.res.Configuration config) {
        super.onConfigurationChanged(config);
        if(lock!=null)syncLanguage(false);
    }

    private void syncLanguage(boolean report) {
        if(changingLanguage || isDestroyed() || isFinishing())return;
        if(!FinLocale.resolved(this).equals(locale)){
            changingLanguage=true;
            recreate();
            return;
        }
        if(!ready || !lock.accessible())return;
        String current=FinLocale.language(this);
        if(!report && current.equals(language))return;
        language=current;
        web.evaluateJavascript("window.FINMATE_LOCALE="+FinLocale.payload(this)+
                ";if(typeof window.localeChanged==='function')window.localeChanged(window.FINMATE_LOCALE);",null);
    }

    @Override protected void onResume() {
        super.onResume();
        foreground=true;
        syncLanguage(false);
        if(!changingLanguage)lock.resume();
    }
    @Override protected void onPause() {
        foreground=false;
        lock.pause();
        super.onPause();
    }

    private static final int EXPORT = 31, IMPORT = 32;
    private char[] password;

    // Trasferimento locale facoltativo. Nessuna autorizzazione di archiviazione,
    // nessun provider esportato. Il file di esito contiene solo lo stato della migrazione.
    private JSONObject stagedCatalog(JSONObject manual) {
        migrationFile = null;
        String issue = "read";
        try {
            java.io.File dir = getExternalFilesDir(null);
            if (dir == null) return null;
            // Solo su richiesta una tantum. La WebView confronta il catalogo completo
            // prima di confermare l'unione. Gli altri archivi non vengono migrati.
            java.io.File merge = new java.io.File(dir, "finmate-restaurant.request");
            if (merge.isFile() && merge.length() == 0 && manual.has("categories")) {
                migrationFile = merge;
                return new JSONObject().put("mergeRestaurant",true);
            }
            java.io.File file = new java.io.File(dir, "finmate-categories.pending");
            // Android può rifiutare i file creati dalla shell USB. La richiesta è vuota:
            // solo l'app crea il contenitore, che il PC riempie senza sostituirlo.
            java.io.File prepare = new java.io.File(dir, "finmate-categories.request");
            if (prepare.isFile() && prepare.length() == 0 && prepare.delete() && !file.exists()) {
                file.createNewFile();
                return null;
            }
            long length = file.length();
            if (!file.isFile() || length == 0) return null;
            migrationFile = file;
            if (length > 8192) throw new IOException();
            byte[] bytes = new byte[(int) length];
            try (java.io.DataInputStream in = new java.io.DataInputStream(new java.io.FileInputStream(file))) {
                in.readFully(bytes);
                if (in.read() != -1) throw new IOException();
            }
            issue = "unverified";
            JSONObject request = SyncProvider.verifiedCatalog(bytes);
            JSONObject categories = manual.optJSONObject("categories");
            org.json.JSONArray rows = categories == null ? null : categories.optJSONArray("catalog");
            if (manual.has("walletCatalog") || (rows != null && rows.length() > 0)) {
                migrationResult("existing");
                return null;
            }
            return request;
        } catch (Exception ignored) {
            migrationResult(issue);
            return null;
        }
    }

    private void migrationResult(String status) {
        java.io.File file = migrationFile;
        migrationFile = null;
        if (file == null) return;
        try {
            java.io.File result = new java.io.File(file.getParentFile(), "finmate-categories.result");
            try (OutputStream out = new java.io.FileOutputStream(result)) {
                out.write(status.getBytes(StandardCharsets.US_ASCII));
            }
        } catch (Exception ignored) { /* Il salvataggio cifrato rimane indipendente dalla ricevuta. */ }
        finally {
            try { file.delete(); } catch (SecurityException ignored) {}
        }
    }

    private void openWallets() {
        openingWallets = true;
        SyncProvider.IO.execute(() -> {
            String content;
            try {
                byte[] bytes = Snapshot.load(getApplicationContext(), true);
                content = bytes == null ? "{}" : new String(bytes, StandardCharsets.UTF_8);
                importingCatalog = false;
                if (MobileSync.personal(this)) {
                    JSONObject manual = new JSONObject(content);
                    JSONObject request = stagedCatalog(manual);
                    if (request == null && SyncProvider.catalog != null) {
                        JSONObject receipt = manual.optJSONObject("walletCatalog");
                        boolean align = SyncProvider.catalog.has("keep");
                        if (align ? receipt == null || receipt.has("aligned") : receipt != null) SyncProvider.catalog = null;
                        else request = SyncProvider.catalog;
                    }
                    if (request != null) {
                        content = manual.put("importCatalog", request).toString();
                        importingCatalog = true;
                    }
                }
            } catch (Exception e) {
                content = "unreadable";
            }
            final String state = content;
            runOnUiThread(() -> {
                openingWallets = false;
                if (!ready || !lock.accessible()) return;
                WebMessagePort[] pair = web.createWebMessageChannel();
                edits = pair[0];
                edits.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                    @Override public void onMessage(WebMessagePort port, WebMessage message) {
                        if (!ready || !lock.accessible()) return;
                        String value = message.getData();
                        if (value == null) return;
                        if(value.startsWith("language:")){
                            String choice=value.substring(9);
                            if(!"status".equals(choice))FinLocale.set(MainActivity.this,choice);
                            syncLanguage(true);
                            return;
                        }
                        if(value.startsWith("appearance:")){
                            lock.appearance(value.substring(11));
                            return;
                        }
                        if ("lock:status".equals(value)) { reportLock(); return; }
                        if ("lock:enable".equals(value) || "lock:disable".equals(value)) {
                            lock.configure("lock:enable".equals(value));
                            return;
                        }
                        if(value.startsWith("catalog:")) {
                            String issue=value.substring(8);
                            if(issue.matches("missing-[0-9-]{1,16}|review-[0-9]{1,4}|invalid|cancel|save")) {
                                SyncProvider.IO.execute(()->{
                                    if(!importingCatalog)return;
                                    SyncProvider.catalogIssue=issue;
                                    if(!issue.startsWith("review-")){
                                        migrationResult(issue);
                                        importingCatalog=false;
                                        SyncProvider.catalog=null;
                                    }
                                });
                            }
                            return;
                        }
                        if(value.startsWith("pairs:")) {
                            if(MobileSync.personal(MainActivity.this))SyncProvider.pairs=value.substring(6);
                            return;
                        }
                        if(value.startsWith("budget:")) { BudgetAlerts.fromApp(MainActivity.this,value.substring(7)); return; }
                        if(value.startsWith("mobile:")) { mobile(value.substring(7),null); return; }
                        if(value.startsWith("wifi:")) { wifiCommand(value); return; }
                        if (value.startsWith("export:") || value.startsWith("import:")) {
                            chooseFile(value.startsWith("export:") ? EXPORT : IMPORT, value.substring(7));
                        } else SyncProvider.IO.execute(() -> saveWallets(value));
                    }
                });
                web.postWebMessage(new WebMessage(state, new WebMessagePort[]{pair[1]}), Uri.parse(BASE));
                reportLock();
            });
        });
    }

    private void chooseFile(int request, String value) {
        if (password != null || value.codePointCount(0, value.length()) < Backup.MIN_PASSWORD_LENGTH) {
            reply("error");
            return;
        }
        password = value.toCharArray();
        boolean exporting = request == EXPORT;
        Intent picker = new Intent(exporting ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT);
        picker.addCategory(Intent.CATEGORY_OPENABLE);
        picker.setType(exporting ? "application/octet-stream" : "*/*");
        if (exporting) picker.putExtra(Intent.EXTRA_TITLE, "FinMate-" + java.time.LocalDateTime.now().format(
                java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd-HHmmss", java.util.Locale.ROOT)) + ".finmate");
        try {
            startActivityForResult(picker, request);
        } catch (RuntimeException e) {
            Arrays.fill(password, (char) 0);
            password = null;
            reply("error");
        }
    }

    @Override protected void onActivityResult(int request, int code, Intent result) {
        super.onActivityResult(request, code, result);
        if (request == AppLock.CREDENTIAL) { lock.credentialResult(code); return; }
        if (request != IMPORT && request != EXPORT) return;
        if (password == null) {
            android.widget.Toast.makeText(this, FinLocale.text(this,"backup_interrupted"), android.widget.Toast.LENGTH_LONG).show();
            return;
        }
        Uri uri = result == null ? null : result.getData();
        if (code != RESULT_OK || uri == null || !"content".equals(uri.getScheme())) {
            Arrays.fill(password, (char) 0);
            password = null;
            reply("cancelled");
            return;
        }
        // Il selettore può terminare prima di onResume. Dopo un annullamento dello
        // sblocco manteniamo la selezione in memoria per il pulsante Riprova.
        selectedFile = uri;
        selectedRequest = request;
        if (lock.accessible()) processSelectedFile();
    }

    private void processSelectedFile() {
        Uri uri = selectedFile;
        int request = selectedRequest;
        char[] secret = password;
        selectedFile = null;
        password = null;
        SyncProvider.IO.execute(() -> {
            try {
                if (request == EXPORT) {
                    byte[] data = Snapshot.load(getApplicationContext(), true);
                    if (data == null) data = "{\"opening\":{\"cash\":0},\"entries\":[],\"nextId\":1}".getBytes(StandardCharsets.UTF_8);
                    byte[] sealed = Backup.encrypt(data, secret);
                    try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                        out.write(sealed);
                    }
                    if (!Arrays.equals(sealed, readBackup(uri))) throw new IOException();
                    runOnUiThread(() -> reply("exported"));
                } else {
                    byte[] data = Backup.decrypt(readBackup(uri), secret);
                    if (data.length > Snapshot.LIMIT) throw new IOException();
                    // Preview only. The existing save path runs after explicit confirmation.
                    String json = StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(data)).toString();
                    runOnUiThread(() -> reply("preview:" + json));
                }
            } catch (Exception e) {
                runOnUiThread(() -> reply("error"));
            } finally {
                Arrays.fill(secret, (char) 0);
            }
        });
    }

    private byte[] readBackup(Uri uri) throws IOException {
        try (InputStream input = getContentResolver().openInputStream(uri);
             ByteArrayOutputStream data = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            for (int n; (n = input.read(buf)) != -1;) {
                if (data.size() + n > Backup.MAX_FILE_BYTES) throw new IOException();
                data.write(buf, 0, n);
            }
            return data.toByteArray();
        }
    }

    private boolean restaurantRequest() {
        return migrationFile != null && "finmate-restaurant.request".equals(migrationFile.getName());
    }

    private boolean restaurantMerged(JSONObject data) throws Exception {
        org.json.JSONArray catalog = data.getJSONObject("categories").getJSONArray("catalog");
        for (int i=0; i<catalog.length(); i++) {
            JSONObject row = catalog.getJSONObject(i);
            if ("food".equals(row.optString("parent")) && "Ristorante".equals(row.optString("id"))) {
                JSONObject dest = row.getJSONObject("to");
                return "c5".equals(dest.getString("id")) && dest.getString("sub").isEmpty();
            }
        }
        return false;
    }

    private void saveWallets(String json) {
        try {
            JSONObject data = new JSONObject(json);
            data.getJSONObject("opening");
            data.getJSONArray("entries");
            if (data.getLong("nextId") <= 0) throw new IOException();
            if (data.has("importCatalog")) throw new IOException();
            if (importingCatalog && restaurantRequest()) {
                if (!restaurantMerged(data)) throw new IOException();
            } else if (importingCatalog) {
                JSONObject receipt = data.getJSONObject("walletCatalog");
                if (migrationFile != null) {
                    JSONObject aligned = receipt.getJSONObject("aligned");
                    if (aligned.getInt("groups") != 8 || aligned.getInt("subs") != 20
                            || aligned.getInt("children") != 18) throw new IOException();
                } else if (SyncProvider.catalog.has("keep") && !receipt.has("aligned")) throw new IOException();
            }
            byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
            Snapshot.save(getApplicationContext(), new ByteArrayInputStream(bytes), true);
            if (!Arrays.equals(bytes, Snapshot.load(getApplicationContext(), true))) throw new IOException();
            if (importingCatalog) {
                migrationResult(restaurantRequest() ? "merged" : "saved 8 20 18");
                SyncProvider.catalog = null;
                SyncProvider.catalogIssue="";
                importingCatalog = false;
            }
            runOnUiThread(() -> reply("saved"));
        } catch (Exception e) {
            runOnUiThread(() -> reply("error"));
        }
    }

    private void reply(String status) {
        if (!ready || edits == null) return;
        if (!lock.accessible()) { pendingReply = status; return; }
        pendingReply = null;
        edits.postMessage(new WebMessage(status));
    }

    @Override protected void onNewIntent(Intent incoming) {
        super.onNewIntent(incoming);
        setIntent(incoming);
        if(ready && lock.accessible())receiveReturn();
    }

    private boolean receiveReturn(){
        Intent intent=getIntent();
        if(intent!=null && BudgetAlerts.OPEN.equals(intent.getAction())){
            setIntent(new Intent(this,MainActivity.class));
            web.evaluateJavascript("window.openBudgetAlert()",null);
            return false;
        }
        if(MobileSync.pcOnly(this) || intent==null || !Intent.ACTION_VIEW.equals(intent.getAction()))return false;
        Uri uri=intent.getData();
        setIntent(new Intent(this,MainActivity.class));
        if(uri==null)return false;
        String link=uri.toString();
        if(MobileSync.personal(this) ? !link.startsWith(PersonalAis.HTTPS+"?")
                : !(link.startsWith(AisFlow.HTTPS+"?") || link.startsWith(AisFlow.REDIRECT+"?")))return false;
        mobile("callback",uri);
        return true;
    }

    private void pasteReturn(){
        SandboxConsent.paste(this,uri->{
            if(!lock.accessible())return;
            if(uri==null)render();
            else mobile("callback",uri);
        });
    }

    private void render() { mobile("status",null); }

    private void mobile(String input,Uri callback) {
        if(!ready || !lock.accessible())return;
        if (MobileSync.pcOnly(this)) {
            if ("resume".equals(input) || "status".equals(input)) renderPc();
            return;
        }
        JSONObject command;
        try {
            command=input.startsWith("{")?new JSONObject(input):new JSONObject().put("action",input);
            if("return".equals(command.optString("action"))){pasteReturn();return;}
            if ("privacy".equals(command.optString("action")) || "terms".equals(command.optString("action"))) {
                String url="terms".equals(command.optString("action"))?NoticeActivity.TERMS:NoticeActivity.PRIVACY;
                startActivity(new Intent(this,NoticeActivity.class).setAction(Intent.ACTION_VIEW).setData(Uri.parse(url)));
                return;
            }
            if("links".equals(command.optString("action"))){
                try { SandboxConsent.linkSettings(this); }
                catch(RuntimeException e){
                    android.widget.Toast.makeText(this,FinLocale.text(this,"link_settings"),android.widget.Toast.LENGTH_LONG).show();
                    render();
                }
                return;
            }
        }catch(Exception e){render();return;}
        if("callback".equals(command.optString("action")))web.evaluateJavascript("window.mobileReading()",null);
        android.content.Context context=getApplicationContext();
        MobileSync.IO.execute(()->{
            try {
                MobileSync.Result result=MobileSync.run(context,command,callback);
                String panel=literal(result.panel), data=result.data==null?null:literal(result.data);
                runOnUiThread(()->{
                    if(!ready || !lock.accessible()){
                        String action=command.optString("action");
                        if(result.data!=null && !result.panel.optBoolean("demo") && ("refresh".equals(action) || "select".equals(action) || "callback".equals(action)))
                            SyncProvider.IO.execute(()->BudgetAlerts.afterSync(context,result.data));
                        return;
                    }
                    web.evaluateJavascript("window.mobileState("+panel+");",null);
                    if(data==null){
                        if(!pcMode){pcMode=true;restartWifi();}
                        renderPc();
                    } else {
                        if(pcMode){pcMode=false;stopWifi();}
                        web.evaluateJavascript("window.renderMoney("+data+");",null);
                    }
                    if(result.copy!=null){
                        getSystemService(android.content.ClipboardManager.class).setPrimaryClip(
                                android.content.ClipData.newPlainText("FinMate",result.copy));
                    }
                    if(result.link!=null){
                        try {
                            if (PersonalAis.PORTAL.equals(result.link) || PersonalAis.CONSENTS.equals(result.link)) {
                                startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(result.link)).addCategory(Intent.CATEGORY_BROWSABLE));
                            } else startActivity(SandboxConsent.browser(result.link));
                        } catch(Exception e){
                            mobile("cancel",null);
                            android.widget.Toast.makeText(this,FinLocale.text(this,"browser_unavailable"),android.widget.Toast.LENGTH_LONG).show();
                        }
                    }
                });
                if("resume".equals(command.optString("action")) && result.panel.optBoolean("auto")){
                    try { MobileSync.automatic(context,false); } catch(Exception ignored) {}
                }
            }catch(Exception e){
                runOnUiThread(()->{
                    if(ready && lock.accessible())web.evaluateJavascript("window.mobileState({mode:'phone',message:"+
                            JSONObject.quote(FinLocale.text(this,"storage_unavailable"))+"});window.bankError()",null);
                });
            }
        });
    }

    static String literal(JSONObject value){
        return "JSON.parse("+JSONObject.quote(value.toString()).replace("\u2028","\\u2028").replace("\u2029","\\u2029")+")";
    }

    private void renderPc() {
        if (!ready || !lock.accessible()) return;
        SyncProvider.IO.execute(() -> {
            try {
                byte[] data = Snapshot.load(getApplicationContext());
                String json = data == null ? "{}" : new String(data, StandardCharsets.UTF_8);
                // Parse a quoted string; the snapshot is never executed as JavaScript.
                String literal = JSONObject.quote(json)
                        .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
                runOnUiThread(() -> {
                    if (pcMode && ready && lock.accessible()) web.evaluateJavascript("window.renderMoney(JSON.parse(" + literal + "));", null);
                });
            } catch (Exception e) {
                runOnUiThread(() -> {
                    if (ready && lock.accessible()) web.evaluateJavascript("window.bankError()", null);
                });
            }
        });
    }

    private void unavailable() {
        if (isFinishing() || isDestroyed()) return;
        ready = false;
        TextView message = new TextView(this);
        message.setGravity(android.view.Gravity.CENTER);
        message.setText(FinLocale.text(this,"data_unavailable"));
        setContentView(message);
    }

    // Tastiera esterna: stesso comando del pulsante di recupero, solo con app aperta e sbloccata.
    @Override public boolean dispatchKeyEvent(android.view.KeyEvent event) {
        if (event.getKeyCode()==android.view.KeyEvent.KEYCODE_F8 && event.hasNoModifiers()
                && foreground && ready && hasWindowFocus() && lock.accessible() && MobileSync.personal(this)) {
            if (event.getAction()==android.view.KeyEvent.ACTION_DOWN && event.getRepeatCount()==0)
                web.evaluateJavascript("window.retryValidationNow()",null);
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    private void back() {
        if (!ready || !lock.accessible()) { finish(); return; }
        web.evaluateJavascript("typeof window.moneyBack === 'function' && window.moneyBack()",
            handled -> { if (!"true".equals(handled)) finish(); });
    }

    @Override public void onBackPressed() { back(); }

    @Override protected void onDestroy() {
        ready = false;
        lock.destroy();
        selectedFile = null;
        pendingReply = null;
        stopWifi();
        getContentResolver().unregisterContentObserver(pairing);
        getContentResolver().unregisterContentObserver(observer);
        if (web.getParent() instanceof FrameLayout) ((FrameLayout) web.getParent()).removeView(web);
        if (password != null) Arrays.fill(password, (char) 0);
        if (edits != null) edits.close();
        web.destroy();
        super.onDestroy();
    }
}
