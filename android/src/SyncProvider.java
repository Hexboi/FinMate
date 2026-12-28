package it.finmate.core;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.Binder;
import android.os.ParcelFileDescriptor;

import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class SyncProvider extends ContentProvider {
    static Uri STATUS, WIFI;
    private static final String WALLET_CATALOG_SHA256 = "7ea146f0060e11ead5c0ea3c3dc33d78b9d03ddfd242036bee1a751452e8e55e";
    private static final String MATCH_WALLET_SHA256 = "70b8d121c1965cc3aaad8aec7523ccd6d76c4f5a2f244e549ad6b5463c8f3d5d";
    // Solo in memoria, dopo il controllo dell'impronta del messaggio USB.
    static volatile JSONObject catalog;
    static volatile String pairs;
    static volatile String catalogIssue="";
    private Uri base, snapshot;
    // Single worker for the PC bridge and its UI reads. Preview requests use MobileSync.IO.
    static final ExecutorService IO = Executors.newSingleThreadExecutor();

    @Override public boolean onCreate() {
        base = Uri.parse("content://" + getContext().getPackageName() + ".sync");
        STATUS = Uri.withAppendedPath(base, "status");
        WIFI = Uri.withAppendedPath(base, "wifi");
        snapshot = Uri.withAppendedPath(base, "snapshot");
        return true;
    }

    // Solo esiti aggregati alla shell autorizzata. Nessun identificativo o importo.
    private static JSONObject cardChecks(JSONObject card,JSONObject categories) throws Exception {
        java.util.Set<String> assigned=new java.util.HashSet<>();
        JSONObject items=categories==null?null:categories.optJSONObject("items");
        if(items!=null)for(java.util.Iterator<String> it=items.keys();it.hasNext();){
            String key=it.next();
            if(key.startsWith("b:tasca:"))assigned.add(key.substring("b:tasca:".length()));
        }
        JSONObject checks=new JSONObject().put("balance",card.optJSONObject("balance")!=null);
        for(String field:new String[]{"transactions","history","cardReview"}){
            org.json.JSONArray rows=card.optJSONArray(field);
            checks.put(field,rows!=null && rows.length()>0);
            for(int i=0;rows!=null && i<rows.length();i++)assigned.remove(rows.getJSONObject(i).getString("localId"));
            if("history".equals(field))checks.put("categoriesActive",assigned.isEmpty());
        }
        return checks.put("categoriesPreserved",assigned.isEmpty()).put("genericPairs",AisLedger.genericPairs(card));
    }

    private static ParcelFileDescriptor[] pipe() throws FileNotFoundException {
        try {
            return ParcelFileDescriptor.createReliablePipe();
        } catch (IOException e) {
            throw new FileNotFoundException();
        }
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        // Check before switching threads. The manifest also requires android.permission.DUMP.
        if (Binder.getCallingUid() != 2000) throw new SecurityException();
        if (MobileSync.preview(getContext())) return previewFile(uri, mode);
        // Solo una richiesta esplicita dalla shell autorizzata. La chiave privata resta nel Keystore.
        if ((MobileSync.pcOnly(getContext()) || MobileSync.personal(getContext())) && "r".equals(mode) &&
                Uri.withAppendedPath(base, "ais-certificate").equals(uri)) {
            final ParcelFileDescriptor[] ends = pipe();
            IO.execute(() -> {
                try (OutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(ends[1])) {
                    out.write(AisApi.prepareIdentity().toString().getBytes(StandardCharsets.UTF_8));
                } catch (Exception ignored) {} // Nessuna risposta valida in caso di errore.
            });
            return ends[0];
        }
        if (MobileSync.personal(getContext())) {
            String path = uri.getLastPathSegment();
            if (path != null && Uri.withAppendedPath(base, path).equals(uri)) {
                if ("w".equals(mode) && "catalog".equals(path)) {
                    ParcelFileDescriptor[] ends = pipe();
                    IO.execute(() -> receiveCatalog(ends[0]));
                    return ends[1];
                }
                if ("w".equals(mode) && "ais-config".equals(path)) {
                    ParcelFileDescriptor[] ends = pipe();
                    MobileSync.IO.execute(() -> configurePersonal(ends[0]));
                    return ends[1];
                }
                if ("r".equals(mode) && "ais-status".equals(path)) {
                    ParcelFileDescriptor[] ends = pipe();
                    MobileSync.IO.execute(() -> {
                        try (OutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(ends[1])) {
                            JSONObject root=MobileSync.read(getContext());
                            JSONObject report=MobileSync.personalReport(getContext(),root);
                            // Solo esiti locali, senza nomi, riferimenti o dati delle rate.
                            report.put("catalogIssue",catalogIssue).put("catalogReady",catalog!=null).put("catalogImported",false);
                            try {
                                byte[] saved=Snapshot.load(getContext(),true);
                                JSONObject manual=saved==null?new JSONObject():new JSONObject(new String(saved,StandardCharsets.UTF_8));
                                JSONObject receipt=manual.optJSONObject("walletCatalog");
                                if (receipt!=null) report.put("catalogImported",true)
                                    .put("catalogGroups",receipt.getInt("groups"))
                                    .put("catalogSubs",receipt.getInt("subcategories"))
                                    .put("catalogChildren",receipt.getInt("children"))
                                    .put("removedGroups",receipt.optInt("removedGroups"))
                                    .put("removedSubs",receipt.optInt("removedSubs"));
                                JSONObject aligned=receipt==null?null:receipt.optJSONObject("aligned");
                                if(aligned!=null)report.put("walletGroups",aligned.getInt("groups"))
                                    .put("restoredSubs",aligned.optInt("restored")).put("walletSubs",aligned.getInt("subs")).put("walletChildren",aligned.getInt("children"))
                                    .put("extraGroupsRemoved",aligned.getInt("removedGroups"))
                                    .put("extraSubsRemoved",aligned.getInt("removedSubs"));
                                JSONObject categories=manual.optJSONObject("categories");
                                JSONObject phone=root.optJSONObject("phone");
                                if(phone!=null && phone.has("tasca"))
                                    report.put("cardChecks",cardChecks(phone.getJSONObject("tasca"),categories));
                                String latest=pairs;
                                if(latest!=null && phone!=null && phone.has("tasca")){
                                    JSONObject info=new JSONObject(latest);
                                    if(phone.getJSONObject("tasca").getString("updatedAt").equals(info.opt("at"))){
                                        byte[] previous=Snapshot.load(getContext());
                                        JSONObject pc=previous==null?new JSONObject():new JSONObject(new String(previous,StandardCharsets.UTF_8));
                                        report.put("pairChecks",AisLedger.pairChecks(pc,info));
                                    }
                                }
                                org.json.JSONArray rows=categories==null?null:categories.optJSONArray("catalog");
                                int archived=0, roots=0, styled=0;
                                boolean linkedBudget=false;
                                JSONObject budgets=manual.optJSONObject("budgets");
                                for(int i=0;rows!=null && i<rows.length();i++){
                                    JSONObject row=rows.getJSONObject(i);
                                    if(!row.getString("parent").isEmpty() && !row.has("to") && row.has("icon")
                                            && !"sub".equals(row.getString("icon")))styled++;
                                    if(!row.optBoolean("archived"))continue;
                                    archived++;
                                    if(!row.getString("parent").isEmpty())continue;
                                    roots++;
                                    if(budgets!=null)for(java.util.Iterator<String> it=budgets.keys();it.hasNext();)
                                        if(budgets.getJSONObject(it.next()).has(row.getString("id")))linkedBudget=true;
                                }
                                report.put("archivedGroups",roots).put("archivedSubs",archived-roots)
                                    .put("archivedBudget",linkedBudget).put("styledSubs",styled);
                                boolean affected=false;
                                if(budgets!=null)for(java.util.Iterator<String> it=budgets.keys();it.hasNext();){
                                    JSONObject limits=budgets.getJSONObject(it.next());
                                    for(String id:new String[]{"groceries","bills","health","leisure","travel","education","family","tax"})
                                        if(limits.has(id))affected=true;
                                }
                                report.put("budgetOnExtraGroup",affected);
                                JSONObject plan=manual.optJSONObject("investments");
                                if(plan==null)plan=manual.optJSONObject("trPlan");
                                report.put("planConfigured",plan!=null && plan.getJSONArray("rules").length()>0);
                            } catch (Exception ignored) {}
                            out.write(report.toString().getBytes(StandardCharsets.UTF_8));
                        } catch (Exception ignored) {}
                    });
                    return ends[0];
                }
                if ("w".equals(mode) && "ledger".equals(path)) {
                    ParcelFileDescriptor[] ends = pipe();
                    IO.execute(() -> receiveLedger(ends[0]));
                    return ends[1];
                }
                if ("r".equals(mode) && ("ledger-challenge".equals(path) || "ledger-receipt".equals(path))) {
                    ParcelFileDescriptor[] ends = pipe();
                    IO.execute(() -> ledgerReply(ends[1], "ledger-challenge".equals(path)));
                    return ends[0];
                }
            }
        }
        boolean upload = snapshot.equals(uri) && "w".equals(mode);
        boolean config = WIFI.equals(uri);
        if (config && "w".equals(mode)) upload = true;
        if (!upload && !((STATUS.equals(uri) || config) && "r".equals(mode))) throw new FileNotFoundException();
        final ParcelFileDescriptor[] pipe = pipe();
        if (upload) {
            if (config) IO.execute(() -> configure(pipe[0]));
            else IO.execute(() -> receive(pipe[0]));
            return pipe[1];
        }
        if (config) IO.execute(() -> identity(pipe[1]));
        else IO.execute(() -> status(pipe[1]));
        return pipe[0];
    }

    // Le due revisioni storiche sono indivisibili sul nuovo archivio personale.
    static JSONObject verifiedCatalog(byte[] bytes) throws Exception {
        String[] parts = new String(bytes, StandardCharsets.UTF_8).split("\\n", -1);
        if (parts.length != 2 || !WALLET_CATALOG_SHA256.equals(sha(parts[0].getBytes(StandardCharsets.UTF_8)))
                || !MATCH_WALLET_SHA256.equals(sha(parts[1].getBytes(StandardCharsets.UTF_8)))) throw new IOException();
        return new JSONObject(parts[1]).put("groups", new JSONObject(parts[0]).getJSONArray("groups"));
    }

    private void receiveCatalog(ParcelFileDescriptor input) {
        try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(input)) {
            byte[] buffer = new byte[32768];
            int size = 0, n;
            while (size < buffer.length && (n = in.read(buffer, size, buffer.length - size)) > 0) size += n;
            if (size == 0 || in.read() != -1) return;
            String hash = sha(java.util.Arrays.copyOf(buffer, size));
            if (!WALLET_CATALOG_SHA256.equals(hash) && !MATCH_WALLET_SHA256.equals(hash)) return;
            catalogIssue="";
            catalog = new JSONObject(new String(buffer, 0, size, StandardCharsets.UTF_8));
        } catch (Exception ignored) {}
    }

    private void configurePersonal(ParcelFileDescriptor input) {
        try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(input)) {
            byte[] data = new byte[36];
            for (int i = 0; i < data.length; i++) {
                int c = in.read();
                if (c == -1) return;
                data[i] = (byte)c;
            }
            if (in.read() != -1) return;
            String id = new String(data, StandardCharsets.US_ASCII);
            if (UUID.fromString(id).toString().equalsIgnoreCase(id))
                MobileSync.configurePersonal(getContext(), id);
        } catch (Exception ignored) {}
    }

    // Solo in memoria. Una nuova richiesta invalida la precedente.
    private Passport pending;
    private String receipt = "";

    private void ledgerReply(ParcelFileDescriptor output, boolean challenge) {
        try (OutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(output)) {
            if (challenge) {
                pending = null;
                receipt = "";
                Passport next = new Passport();
                out.write(next.challenge(getContext()).getBytes(StandardCharsets.US_ASCII));
                pending = next;
            } else {
                out.write(receipt.getBytes(StandardCharsets.US_ASCII));
            }
        } catch (Exception ignored) {}
    }

    private void receiveLedger(ParcelFileDescriptor input) {
        Passport request = pending;
        pending = null;
        receipt = "";
        try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(input)) {
            if (request != null) receipt = request.receive(getContext(), in);
        } catch (Exception ignored) {
            receipt = request == null ? "REQUEST" : request.step;
        }
    }

    private ParcelFileDescriptor previewFile(Uri uri, String mode) throws FileNotFoundException {
        String path = uri.getLastPathSegment();
        boolean setup = ("setup".equals(path) || "recover".equals(path)) && "w".equals(mode);
        boolean read = "r".equals(mode) &&
            ("public".equals(path) || "certificate".equals(path) || "report".equals(path));
        if (!(setup || read) || !Uri.withAppendedPath(base, path).equals(uri)) throw new FileNotFoundException();
        final ParcelFileDescriptor[] pipe = pipe();
        if (setup) {
            MobileSync.IO.execute(() -> setupSandbox(pipe[0],"recover".equals(path)));
            return pipe[1];
        }
        MobileSync.IO.execute(() -> {
            try (OutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(pipe[1])) {
                String value = "public".equals(path) ? AisApi.publicKeyPem() :
                    "certificate".equals(path) ? AisApi.certificatePem() : MobileSync.report(getContext()).toString();
                out.write(value.getBytes(StandardCharsets.UTF_8));
            } catch (Exception ignored) {}
        });
        return pipe[0];
    }

    private void setupSandbox(ParcelFileDescriptor input,boolean recover) {
        try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(input)) {
            byte[] data = new byte[64];
            int size = 0;
            for (int c; (c = in.read()) != -1;) {
                if (size == data.length || (c < 32 && c != '\r' && c != '\n' && c != '\t')) return;
                data[size++] = (byte)c;
            }
            String reference = new String(data, 0, size, StandardCharsets.US_ASCII).trim();
            if (reference.length() != 36 || !UUID.fromString(reference).toString().equalsIgnoreCase(reference)) return;
            if(recover)MobileSync.recover(getContext(),reference);
            else MobileSync.provision(getContext(),reference);
        } catch (Exception ignored) {}
    }

    // Only the USB shell can provision a pairing. It never reads the token back.
    private void configure(ParcelFileDescriptor input) {
        try (InputStream stream = new ParcelFileDescriptor.AutoCloseInputStream(input);
             ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            for (int c; (c=stream.read())!=-1;) {
                if (bytes.size()>=256) throw new IOException();
                bytes.write(c);
            }
            byte[] data=bytes.toByteArray();
            JSONObject pair=new JSONObject(new String(data, StandardCharsets.UTF_8));
            if (!pair.getString("token").matches("[0-9a-f]{64}") ||
                !pair.getString("address").equals(WifiSync.address(getContext()))) return;
            Snapshot.save(getContext(),new ByteArrayInputStream(data),"pairing");
            getContext().getContentResolver().notifyChange(WIFI,null,0);
        } catch (Exception ignored) {}
    }

    private void identity(ParcelFileDescriptor output) {
        try (OutputStream stream = new ParcelFileDescriptor.AutoCloseOutputStream(output)) {
            String address=WifiSync.address(getContext());
            if(address==null) return;
            JSONObject identity=new JSONObject().put("address",address).put("fingerprint",WifiSync.fingerprint());
            byte[] stored=Snapshot.load(getContext(),"pairing");
            if(stored!=null){
                String token=new JSONObject(new String(stored,StandardCharsets.UTF_8)).optString("token");
                identity.put("tag", sha(token.getBytes(StandardCharsets.US_ASCII)));
            }
            stream.write(identity.toString().getBytes(StandardCharsets.US_ASCII));
        } catch (Exception ignored) {}
    }

    static String sha(byte[] bytes) throws Exception {
        return hex(MessageDigest.getInstance("SHA-256").digest(bytes));
    }

    static String hex(byte[] digest) {
        String hex = "0123456789abcdef";
        StringBuilder hash = new StringBuilder(64);
        for (byte b : digest) hash.append(hex.charAt((b & 255) >>> 4)).append(hex.charAt(b & 15));
        return hash.toString();
    }

    private void receive(ParcelFileDescriptor input) {
        try (InputStream stream = new ParcelFileDescriptor.AutoCloseInputStream(input)) {
            Snapshot.save(getContext(), stream);
            getContext().getContentResolver().notifyChange(STATUS, null, 0);
        } catch (Exception ignored) {
            // No private data in logs. The sender checks /status against its original bytes.
        }
    }

    private void status(ParcelFileDescriptor output) {
        try (OutputStream stream = new ParcelFileDescriptor.AutoCloseOutputStream(output)) {
            byte[] data = Snapshot.load(getContext());
            String result = data == null ? "empty" : sha(data);
            stream.write(result.getBytes(StandardCharsets.US_ASCII));
        } catch (Exception ignored) {
            // An unreadable file yields no acknowledgement.
        }
    }

    @Override public String getType(Uri uri) { return null; }
    @Override public Cursor query(Uri uri, String[] p, String s, String[] a, String o) {
        throw new UnsupportedOperationException();
    }
    @Override public int update(Uri uri, ContentValues v, String s, String[] a) {
        throw new UnsupportedOperationException();
    }
    @Override public Uri insert(Uri uri, ContentValues v) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String s, String[] a) { throw new UnsupportedOperationException(); }
}
