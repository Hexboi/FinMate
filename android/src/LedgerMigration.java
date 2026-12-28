package it.finmate.core;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeFormatterBuilder;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

// Anteprima in memoria. Nessuna autorizzazione, scrittura o modifica della copia 2.0.
final class LedgerMigration {
    private static final Pattern ID=Pattern.compile("[A-Za-z0-9_-]{1,80}");
    private static final Pattern DIGEST=Pattern.compile("[a-f0-9]{64}");
    private static final DateTimeFormatter ISO=new DateTimeFormatterBuilder().appendInstant(3).toFormatter(Locale.ROOT);

    private LedgerMigration() {}

    private static void check(boolean ok) {
        if(!ok)throw new IllegalArgumentException("Registro non compatibile con la copia 2.0");
    }

    private static void fields(JSONObject data,String... allowed) {
        List<String> names=Arrays.asList(allowed);
        for(Iterator<String> it=data.keys();it.hasNext();)check(names.contains(it.next()));
    }

    private static String text(JSONObject obj,String key,int min,int max) {
        Object value=obj.opt(key);
        check(value instanceof String);
        String s=(String)value;
        check(s.length()>=min && s.length()<=max);
        return s;
    }

    private static void money(JSONObject obj) {
        Object amount=obj.opt("cents");
        check("EUR".equals(obj.opt("currency")) && (amount instanceof Integer || amount instanceof Long));
        long cents=((Number)amount).longValue();
        check(cents>=-9007199254740991L && cents<=9007199254740991L);
    }

    private static LocalDate date(JSONObject obj,String field) {
        return obj.isNull(field)?null:LocalDate.parse(text(obj,field,10,10));
    }

    private static void balance(String id,JSONObject b) {
        fields(b,"cents","currency","type","date");
        money(b);
        date(b,"date");
        String type=text(b,"type",1,16);
        check("tasca".equals(id)?type.matches("FWAV|ITAV|CLAV|CLBD"):
            "bcc".equals(id)?type.matches("ITAV|CLAV|CLBD|ITBD"):type.matches("ITAV|CLAV|CLBD|ITBD|TR_AVAILABLE|TR_CURRENT"));
    }

    private static void rows(JSONArray list,String id,boolean history,LocalDate end,Set<String> ids) throws Exception {
        boolean bcc="bcc".equals(id);
        LocalDate from=end.minusDays(29);
        for(int i=0;i<list.length();i++){
            JSONObject row=list.getJSONObject(i);
            fields(row,"localId","cents","currency","date","bookingDate","dateKind","title","refHash",
                "description","partyIban","trConfirmed","cardRef");
            String local=text(row,"localId",1,80);
            check(ID.matcher(local).matches() && ids.add(local));
            money(row);
            text(row,"title",1,1000);
            check(row.has("date") && row.has("dateKind"));
            LocalDate day=date(row,"date"), book=date(row,"bookingDate");
            if(day==null)check(row.isNull("dateKind") && book==null);
            else check(Arrays.asList("operazione","contabile","valuta").contains(row.opt("dateKind")));
            if(row.has("bookingDate") && !"operazione".equals(row.opt("dateKind")))
                check("contabile".equals(row.opt("dateKind")) ? day.equals(book) : book==null);
            LocalDate posted=book!=null?book:day;
            check(history ? posted!=null && posted.isBefore(from) :
                posted==null || (!posted.isBefore(from) && !posted.isAfter(end)));
            if(row.has("cardRef"))check("tasca".equals(id) && DIGEST.matcher(text(row,"cardRef",64,64)).matches());
            if(!row.isNull("refHash"))check(DIGEST.matcher(text(row,"refHash",64,64)).matches());
            if(!bcc)check(!row.has("description") && !row.has("partyIban") && !row.has("trConfirmed"));
            if(row.has("description"))text(row,"description",0,1000);
            if(!row.isNull("partyIban"))text(row,"partyIban",0,80);
            if(row.has("trConfirmed") && !Boolean.TRUE.equals(row.opt("trConfirmed")))
                check(DIGEST.matcher(text(row,"trConfirmed",64,64)).matches());
        }
    }

    // Righe e saldi sono oggetti piatti. L'ordine delle proprietà JSON è irrilevante.
    private static void equalFields(JSONObject actual,JSONObject expected) throws Exception {
        check(actual.length()==expected.length());
        for(Iterator<String> it=actual.keys();it.hasNext();){
            String key=it.next();
            check(actual.get(key).equals(expected.get(key)));
        }
    }

    private static void compare(JSONObject state,JSONObject snapshot20) throws Exception {
        JSONArray previous=snapshot20.getJSONArray("accounts"), next=AisLedger.snapshot(state).getJSONArray("accounts");
        check(previous.length()==next.length());
        for(int i=0;i<next.length();i++){
            JSONObject a=next.getJSONObject(i), b=previous.getJSONObject(i);
            check(a.get("id").equals(b.opt("id")) && a.get("updatedAt").equals(b.opt("updatedAt")));
            equalFields(a.getJSONObject("balance"),b.getJSONObject("balance"));
            JSONArray rows=a.getJSONArray("transactions"), old=b.getJSONArray("transactions");
            check(rows.length()==old.length());
            for(int j=0;j<rows.length();j++)equalFields(rows.getJSONObject(j),old.getJSONObject(j));
        }
    }

    private static Instant records(String id,JSONObject item,Set<String> ids) throws Exception {
        String timestamp=text(item,"updatedAt",24,24);
        Instant now=Instant.parse(timestamp);
        check(ISO.format(now).equals(timestamp));
        LocalDate end=now.atZone(ZoneOffset.UTC).toLocalDate();
        balance(id,item.getJSONObject("balance"));
        rows(item.getJSONArray("transactions"),id,false,end,ids);
        rows(item.getJSONArray("history"),id,true,end,ids);
        return now;
    }

    // I nuovi UID identificano la sessione. L'identità del rapporto resta il suo hash.
    static void checkFirstRead(JSONObject prepared,JSONObject fresh) throws Exception {
        checkRead(prepared,fresh,null);
    }

    // Con consensi separati solo il rapporto appena letto deve avere un nuovo aggiornamento.
    static void checkRead(JSONObject prepared,JSONObject fresh,String changed) throws Exception {
        if(changed!=null)AisFlow.account(changed);
        Set<String> uids=new HashSet<>(), ids=new HashSet<>(), hashes=new HashSet<>();
        JSONArray before=AisLedger.snapshot(prepared).getJSONArray("accounts");
        Set<String> held=new HashSet<>();
        Set<String> enriched="tasca".equals(changed)
                ? AisLedger.reconcileCard(prepared.getJSONObject("tasca"),fresh.getJSONObject("tasca"),held)
                : java.util.Collections.emptySet();
        JSONArray after=AisLedger.snapshot(fresh).getJSONArray("accounts");
        for(int i=0;i<AisFlow.IDS.length;i++){
            String id=AisFlow.IDS[i];
            JSONObject old=prepared.getJSONObject(id), next=fresh.getJSONObject(id);
            String hash=text(old,"hash",1,4096);
            check(hashes.add(hash) && hash.equals(next.opt("hash")));
            boolean read=changed==null || id.equals(changed);
            if(read || !next.isNull("uid")){
                String uid=text(next,"uid",1,4096).trim().toLowerCase(Locale.ROOT);
                check(!uid.isEmpty() && uids.add(uid));
            }
            Instant updated=records(id,next,ids);
            if(read)check("ok".equals(next.opt("status")) && updated.isAfter(Instant.parse(old.getString("updatedAt"))));

            Map<String,JSONObject> byId=new HashMap<>();
            JSONArray rows=after.getJSONObject(i).getJSONArray("transactions");
            for(int j=0;j<rows.length();j++){
                JSONObject row=rows.getJSONObject(j);
                byId.put(row.getString("localId"),row);
            }
            JSONArray previous=before.getJSONObject(i).getJSONArray("transactions");
            for(int j=0;j<previous.length();j++){
                JSONObject a=previous.getJSONObject(j), b=byId.remove(a.getString("localId"));
                if(b==null && "tasca".equals(id) && held.contains(a.getString("localId")))continue;
                check(b!=null && a.getLong("cents")==b.getLong("cents") && a.get("currency").equals(b.opt("currency")));
                if("tasca".equals(id) && enriched.contains(a.getString("localId")))continue;
                for(String key:new String[]{"date","dateKind","title"})
                    check(java.util.Objects.equals(a.opt(key),b.opt(key)));
                if("matched".equals(a.opt("transfer")))
                    check("matched".equals(b.opt("transfer")) && a.get("peer").equals(b.opt("peer")));
            }
        }
    }

    static JSONObject prepare(JSONObject bundle,JSONObject snapshot20) throws Exception {
        fields(bundle,"format","version","accounts");
        Object version=bundle.opt("version");
        check("finmate-ledger".equals(bundle.opt("format")) && version instanceof Number && "1".equals(version.toString()));
        JSONObject accounts=bundle.getJSONObject("accounts");
        fields(accounts,AisFlow.IDS);
        Set<String> hashes=new HashSet<>(), ids=new HashSet<>();
        for(String id:AisFlow.IDS){
            JSONObject item=accounts.getJSONObject(id);
            fields(item,"hash","updatedAt","balance","transactions","history","iban");
            String hash=text(item,"hash",1,4096);
            check(hash.matches("[^\\s\\p{Cntrl}]+") && hashes.add(hash));
            check("tr".equals(id) || !item.has("iban"));
            if(!item.isNull("iban"))check(text(item,"iban",15,34).matches("[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}"));
            records(id,item,ids);
        }
        compare(accounts,snapshot20);
        return new JSONObject(accounts.toString());
    }
}
