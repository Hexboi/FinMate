package it.finmate.core;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeFormatterBuilder;
import java.time.format.DateTimeParseException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

// Stesso archivio di sync.mjs. Solo snapshot() può alimentare la WebView.
final class AisLedger {
    private static final Pattern ACCOUNT_IBAN = Pattern.compile("[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}");
    private static final long MAX = 9007199254740991L;
    private static final DateTimeFormatter ISO = new DateTimeFormatterBuilder().appendInstant(3).toFormatter(Locale.ROOT);
    private static final Pattern MONEY = Pattern.compile("(-?)([0-9]+)(?:\\.([0-9]{1,2})0*)?");
    private static final Pattern INVALID_REF = Pattern.compile("(?i)notprovided|n/?a|null|unknown|-+|0+");
    private static final Pattern IBAN = Pattern.compile("(?i)\\b(?:IBAN)?(?:I[\\s-]*T(?:[\\s-]*[0-9]){2}" +
        "(?:[\\s-]*[A-Z0-9]){23}|D[\\s-]*E(?:[\\s-]*[0-9]){20}|[A-Z]{2}[0-9]{2}(?:[\\s-]*[A-Z0-9]){11,30})\\b");
    private static final Pattern TRADE = Pattern.compile("(?i)\\btrade[\\s.-]*republic\\b");
    private static final Pattern TRANSFER = Pattern.compile("(?i)\\b(?:bonifico|giroconto)\\b");
    private static final Pattern CONTROL = Pattern.compile("[\\x00-\\x1f\\u202a-\\u202e\\u2066-\\u2069]");
    private static final String HEX = "0123456789abcdef";

    private AisLedger() {}

    static final class Invalid extends IllegalArgumentException {
        final String detail;
        Invalid(String detail){super("Dati AIS non validi");this.detail=detail;}
    }
    private static void check(boolean valid) {
        if (!valid) throw new IllegalArgumentException("Dati AIS non validi");
    }

    private static String text(JSONObject obj, String name) {
        Object v = obj == null ? null : obj.opt(name);
        return v instanceof String ? (String)v : "";
    }

    private static Object nullable(String s) { return s.isEmpty() ? JSONObject.NULL : s; }
    private static String cut(String s, int n) { return s.substring(0, Math.min(n, s.length())); }

    private static JSONObject copy(JSONObject src) throws Exception {
        JSONObject out = new JSONObject();
        if (src != null) for (Iterator<String> it = src.keys(); it.hasNext();) {
            String name = it.next();
            out.put(name, src.get(name));
        }
        return out;
    }

    private static String date(String s) {
        if (s.length() == 10) try { return LocalDate.parse(s).toString(); }
        catch (DateTimeParseException ignored) {}
        return "";
    }

    private static String posted(JSONObject row) {
        String book = text(row,"bookingDate");
        return book.isEmpty() ? text(row,"date") : book;
    }

    private static long cents(JSONObject amount) throws Exception {
        check("EUR".equals(amount.opt("currency")));
        Matcher m = MONEY.matcher(amount.getString("amount"));
        check(m.matches());
        String fraction = m.group(3);
        long value = Long.parseLong(m.group(2) + (fraction == null ? "00" : (fraction + "0").substring(0,2)));
        check(value <= MAX);
        return m.group(1).isEmpty() ? value : -value;
    }

    private static JSONObject balance(String id, JSONArray balances) throws Exception {
        boolean tr = id.equals("tr");
        String[] order = tr ? new String[]{"TR_AVAILABLE","ITAV","CLAV","TR_CURRENT","ITBD","CLBD"} :
            id.equals("tasca") ? new String[]{"FWAV","ITAV","CLAV","CLBD","ITBD"} :
            id.equals("bcc") ? new String[]{"ITAV","CLAV","CLBD","ITBD","FWAV"} :
            new String[]{"ITAV","CLAV","ITBD","CLBD","FWAV"};
        for (String kind : order) {
            JSONObject selected = null;
            for (int i=0; i<balances.length(); i++) {
                JSONObject b = balances.getJSONObject(i);
                if (!"EUR".equals(text(b.optJSONObject("balance_amount"),"currency"))) continue;
                if (kind.startsWith("TR_")) {
                    String type = kind.substring(3), name = text(b,"name").trim();
                    if (!"OTHR".equals(b.opt("balance_type")) ||
                        !(type.equals(name) || ("Balance of type \"" + type + "\"").equals(name))) continue;
                } else if (!kind.equals(b.opt("balance_type"))) continue;
                if (selected != null) {
                    // Alcuni istituti restituiscono una serie giornaliera per lo stesso tipo.
                    check(!tr);
                    int cmp=date(text(b,"reference_date")).compareTo(date(text(selected,"reference_date")));
                    if (cmp<0) continue;
                    if (cmp==0) check(signedBalance(selected)==signedBalance(b));
                }
                selected = b;
                if (!tr && !id.startsWith("bank")) break;
            }
            if (selected != null) return new JSONObject().put("type",kind).put("currency","EUR")
                .put("cents",signedBalance(selected))
                .put("date",nullable(date(text(selected,"reference_date"))));
        }
        throw new IllegalArgumentException("Saldo AIS non riconosciuto");
    }

    private static long signedBalance(JSONObject row) throws Exception {
        long value=cents(row.getJSONObject("balance_amount"));
        if (row.isNull("credit_debit_indicator")) return value;
        String side=text(row,"credit_debit_indicator");
        check("DBIT".equals(side) || "CRDT".equals(side));
        return "DBIT".equals(side) ? -Math.abs(value) : Math.abs(value);
    }

    // JSON.stringify di array di scalari. Il JSON di Android aggiunge escape per le barre oblique.
    private static String tuple(Object... values) {
        StringBuilder out = new StringBuilder("[");
        for (Object value : values) {
            if (out.length()>1) out.append(',');
            if (!(value instanceof String)) { out.append(value); continue; }
            String s = (String)value;
            out.append('"');
            for (int i=0; i<s.length(); i++) {
                char c = s.charAt(i);
                int escape = "\"\\\b\t\n\f\r".indexOf(c);
                if (escape >= 0) out.append('\\').append("\"\\btnfr".charAt(escape));
                else if (Character.isHighSurrogate(c) && i+1<s.length() && Character.isLowSurrogate(s.charAt(i+1)))
                    out.append(c).append(s.charAt(++i));
                else if (c<32 || Character.isSurrogate(c)) out.append(String.format(Locale.ROOT,"\\u%04x",(int)c));
                else out.append(c);
            }
            out.append('"');
        }
        return out.append(']').toString();
    }

    private static String digest(Object... fields) throws Exception {
        byte[] bytes = MessageDigest.getInstance("SHA-256").digest(tuple(fields).getBytes(StandardCharsets.UTF_8));
        StringBuilder out = new StringBuilder(64);
        for (byte b : bytes) out.append(HEX.charAt((b & 255) >>> 4)).append(HEX.charAt(b & 15));
        return out.toString();
    }

    private static JSONObject transaction(JSONObject t, String id, boolean connected) throws Exception {
        boolean debit = "DBIT".equals(t.opt("credit_debit_indicator"));
        check("BOOK".equals(t.opt("status")) && (debit || "CRDT".equals(t.opt("credit_debit_indicator"))));
        long value = Math.abs(cents(t.getJSONObject("transaction_amount")));
        String op = date(text(t,"transaction_date")), book = date(text(t,"booking_date")), val = date(text(t,"value_date"));
        String day = !op.isEmpty() ? op : !book.isEmpty() ? book : val;
        String kind = !op.isEmpty() ? "operazione" : !book.isEmpty() ? "contabile" : !val.isEmpty() ? "valuta" : "";
        String rem = text(t,"remittance_information");
        JSONArray lines = t.optJSONArray("remittance_information");
        if (lines != null) {
            List<String> words = new ArrayList<>();
            for (int i=0; i<lines.length(); i++) if (lines.opt(i) instanceof String) words.add(lines.getString(i));
            rem = String.join(" ",words);
        }
        rem = rem.trim();
        String party = debit ? "creditor" : "debtor";
        JSONObject bank = t.optJSONObject(party + "_account");
        Object iban = bank == null ? null : bank.opt("iban");
        String title = text(t.optJSONObject(party),"name");
        if (title.isEmpty()) title = rem;
        if (title.isEmpty()) title = text(t.optJSONObject("bank_transaction_code"),"description");
        if (title.isEmpty()) title = debit ? "Addebito" : "Accredito";
        JSONObject row = new JSONObject().put("currency","EUR").put("cents",debit ? -value : value)
            .put("date",nullable(day)).put("bookingDate",nullable(book)).put("dateKind",nullable(kind))
            .put("title",cut(CONTROL.matcher(title).replaceAll(" "),1000));
        if (id.equals("bcc")) row.put("partyIban",nullable(text(bank,"iban"))).put("description",cut(rem,1000));
        else if (connected) {
            String number=iban(text(bank,"iban"));
            if (number.isEmpty()) number=mentionedIban(title,rem);
            if (!number.isEmpty()) row.put("partyIban",number);
        }
        Object[] refs = {t.opt("entry_reference"),null,t.opt("end_to_end_id"),iban,rem};
        boolean present = false;
        for (Object ref : refs) if (ref != null && ref != JSONObject.NULL) {
            check(ref instanceof String);
            if (!ref.equals("")) present = true;
        }
        row.put("refHash",present ? digest(refs) : JSONObject.NULL);
        // Se cambia la causale si può ancora confrontare il riferimento fornito dalla carta.
        String ref=text(t,"entry_reference");
        if("tasca".equals(id) && !ref.trim().isEmpty() && !INVALID_REF.matcher(ref.trim()).matches())
            row.put("cardRef",digest(ref,null,null,null,""));
        if (!text(t,"transaction_id").isEmpty()) {
            refs[1] = t.getString("transaction_id");
            row.put("previousHash",digest(refs));
        }
        return row;
    }

    private static boolean same(Object a, Object b) throws Exception {
        if (a instanceof JSONObject && b instanceof JSONObject) {
            JSONObject x = (JSONObject)a, y = (JSONObject)b;
            if (x.length()!=y.length()) return false;
            for (Iterator<String> it=x.keys(); it.hasNext();) {
                String k = it.next();
                if (!y.has(k) || !same(x.get(k),y.get(k))) return false;
            }
            return true;
        }
        if (a instanceof JSONArray && b instanceof JSONArray) {
            JSONArray x = (JSONArray)a, y = (JSONArray)b;
            if (x.length()!=y.length()) return false;
            for (int i=0; i<x.length(); i++) if (!same(x.get(i),y.get(i))) return false;
            return true;
        }
        return Objects.equals(a,b);
    }

    private static final class Seen {
        final JSONObject first;
        int page;
        boolean ambiguous;
        Seen(JSONObject t, int index) { first=t; page=index; }
    }

    // Si elimina solo una copia identica su pagine diverse con riferimento affidabile.
    private static List<JSONObject> readPages(String id, JSONArray pages, boolean connected) throws Exception {
        check(pages.length()>0 && pages.length()<=20);
        Map<String,Seen> refs = new HashMap<>();
        List<JSONObject> raw = new ArrayList<>();
        for (int p=0; p<pages.length(); p++) {
            JSONObject page = pages.getJSONObject(p);
            Object key = page.opt("continuation_key");
            check(key == null || key == JSONObject.NULL || key instanceof String);
            check(!text(page,"continuation_key").isEmpty() == (p+1<pages.length()));
            JSONArray rows = page.getJSONArray("transactions");
            for (int i=0; i<rows.length(); i++) {
                JSONObject t = rows.getJSONObject(i);
                if ("PDNG".equals(t.opt("status"))) continue;
                raw.add(t);
                String ref = text(t,"entry_reference");
                if (ref.trim().isEmpty() || INVALID_REF.matcher(ref.trim()).matches()) continue;
                Seen seen = refs.get(ref);
                if (seen == null) refs.put(ref,new Seen(t,p));
                else {
                    if (seen.page==p || !same(seen.first,t)) seen.ambiguous=true;
                    seen.page=p;
                }
            }
        }
        List<JSONObject> rows = new ArrayList<>();
        for (JSONObject t : raw) {
            Seen seen = refs.get(text(t,"entry_reference"));
            if (seen != null && !seen.ambiguous) {
                if (seen.page < 0) continue;
                seen.page = -1;
            }
            rows.add(transaction(t,id,connected));
        }
        return rows;
    }

    private static List<JSONObject> records(JSONObject item) throws Exception {
        List<JSONObject> rows = new ArrayList<>();
        if (item != null) for (String field : new String[]{"transactions","history"}) {
            if (item.isNull(field)) continue;
            JSONArray array = item.getJSONArray(field);
            for (int i=0; i<array.length(); i++) rows.add(array.getJSONObject(i));
        }
        return rows;
    }

    private static String leg(JSONObject row) {
        Object booking = row.opt("bookingDate");
        if (row.isNull("bookingDate") && "contabile".equals(row.opt("dateKind"))) booking = row.opt("date");
        return tuple(booking,row.opt("date"),row.opt("dateKind"),row.opt("currency"),row.opt("cents"),
            row.opt("title"),row.opt("description"),row.opt("partyIban"));
    }

    private static String proof(JSONObject b, JSONObject t) throws Exception {
        return digest(leg(b),b.opt("refHash"),leg(t),t.opt("refHash"));
    }

    private static final class Window {
        final String from, to;
        Window(Instant now) {
            LocalDate end = now.atZone(ZoneOffset.UTC).toLocalDate();
            from=end.minusDays(29).toString();
            to=end.toString();
        }
        boolean outside(JSONObject row) {
            String d=posted(row);
            return !d.isEmpty() && (d.compareTo(from)<0 || d.compareTo(to)>0);
        }
    }

    // Verifica la vecchia finestra alla sua data, poi sostituisci per intero quella nuova.
    private static void roll(JSONObject item, List<JSONObject> fresh, Instant now) throws Exception {
        Window current = new Window(now);
        Window old = text(item,"updatedAt").isEmpty() ? null : new Window(Instant.parse(item.getString("updatedAt")));
        JSONArray recent = item.optJSONArray("transactions"), history = new JSONArray();
        Map<String,ArrayDeque<String>> ids = new HashMap<>();
        int index=0;
        for (JSONObject row : records(item)) {
            if (recent != null && index++<recent.length() && old != null && old.outside(row)) continue;
            String local = text(row,"localId");
            if (current.outside(row)) {
                history.put(local.isEmpty() ? copy(row).put("localId",UUID.randomUUID().toString()) : row);
            } else if (!local.isEmpty()) {
                ids.computeIfAbsent(leg(row)+text(row,"refHash"), k -> new ArrayDeque<>()).add(local);
            }
        }
        fresh.removeIf(current::outside);
        // Se cambia il numero di copie indistinguibili, una categoria non deve passare all'altra spesa.
        List<String> keys = new ArrayList<>();
        Map<String,Integer> counts = new HashMap<>();
        for (JSONObject row : fresh) {
            String base = leg(row), key = base + text(row,"refHash");
            if (!ids.containsKey(key) && row.has("previousHash")) key = base + text(row,"previousHash");
            if (!ids.containsKey(key)) key = base;
            keys.add(key);
            counts.put(key,counts.getOrDefault(key,0)+1);
        }
        ids.entrySet().removeIf(entry -> entry.getValue().size() != counts.getOrDefault(entry.getKey(),0));
        for (int i=0; i<fresh.size(); i++) {
            ArrayDeque<String> list = ids.get(keys.get(i));
            fresh.get(i).put("localId",list == null ? UUID.randomUUID().toString() : list.removeFirst());
        }
        item.put("transactions",new JSONArray(fresh)).put("history",history);
    }

    // Anche un riferimento sintetico può cambiare dopo una rettifica. Il secondo
    // confronto richiede stessa data, segno, importo, valuta e causale non generica.
    private static String cardDetails(JSONObject row){
        String title=text(row,"title").trim();
        if(row.isNull("date") || title.isEmpty() || "Addebito".equals(title) || "Accredito".equals(title))return "";
        return tuple(row.opt("date"),row.opt("dateKind"),row.opt("currency"),row.opt("cents"),title);
    }

    private static void indexCard(Map<String,JSONObject> index,String key,JSONObject row){
        if(!key.isEmpty())index.put(key,index.containsKey(key) && index.get(key)!=row?null:row);
    }

    private static String datedRef(JSONObject row,String ref){
        return ref.isEmpty() || row.isNull("date") ? "" :
                ref+tuple(row.opt("date"),row.opt("dateKind"),row.opt("currency"),row.opt("cents"));
    }

    static boolean repeatedCardDetails(JSONArray rows) throws Exception {
        Set<String> seen=new HashSet<>();
        for(int i=0;rows!=null && i<rows.length();i++){
            JSONObject row=rows.getJSONObject(i);
            String key=datedRef(row,row.optString("cardRef",text(row,"refHash")));
            if(!key.isEmpty() && !seen.add(key))return true;
        }
        return false;
    }

    // Due addebiti identici non sono distinguibili per posizione. Se la banca
    // completa solo le descrizioni, conserva il gruppo originale, ID inclusi.
    static void keepCardGroups(JSONObject prior,JSONObject next) throws Exception {
        next.remove("retainedDescriptions");
        JSONArray old=prior.getJSONArray("transactions"), fresh=next.getJSONArray("transactions");
        if(!repeatedCardDetails(old))return;
        Map<String,List<JSONObject>> groups=new HashMap<>();
        Map<String,List<Integer>> positions=new HashMap<>();
        for(int i=0;i<old.length();i++){
            JSONObject row=old.getJSONObject(i);
            String key=datedRef(row,row.optString("cardRef",text(row,"refHash")));
            if(!key.isEmpty())groups.computeIfAbsent(key,k->new ArrayList<>()).add(row);
        }
        for(int i=0;i<fresh.length();i++){
            JSONObject row=fresh.getJSONObject(i);
            String key=datedRef(row,row.optString("cardRef",text(row,"refHash")));
            if(groups.containsKey(key))positions.computeIfAbsent(key,k->new ArrayList<>()).add(i);
        }
        for(Map.Entry<String,List<Integer>> pair:positions.entrySet()){
            List<JSONObject> previous=groups.get(pair.getKey());
            List<Integer> indices=pair.getValue();
            if(previous.size()<2 || previous.size()!=indices.size())continue;
            JSONObject first=previous.get(0);
            String title=text(first,"title");
            if(!"Addebito".equals(title) && !"Accredito".equals(title))continue;
            boolean sameGroup=true, changed=false;
            for(int i=0;i<indices.size();i++){
                JSONObject row=fresh.getJSONObject(indices.get(i));
                sameGroup&=leg(first).equals(leg(previous.get(i))) &&
                        Objects.equals(first.opt("bookingDate"),row.opt("bookingDate"));
                changed|=!title.equals(row.opt("title"));
            }
            if(!sameGroup || !changed)continue;
            for(int i=0;i<indices.size();i++)fresh.put(indices.get(i),copy(previous.get(i)));
            next.put("retainedDescriptions",true);
        }
    }

    // Le righe rettificate restano nel registro cifrato, fuori dai totali. Se
    // ricompaiono, recupera l'ID solo con una corrispondenza esatta e univoca.
    private static void reviewCard(JSONObject prior,JSONObject next,List<JSONObject> omitted,
                                   Set<String> oldIds) throws Exception {
        JSONArray previous=prior.optJSONArray("cardReview"), kept=new JSONArray(omitted);
        if(previous!=null){
            Map<String,JSONObject> old=new HashMap<>(), current=new HashMap<>();
            JSONArray rows=next.getJSONArray("transactions");
            for(int i=0;i<rows.length();i++){
                JSONObject row=rows.getJSONObject(i);
                indexCard(current,leg(row)+text(row,"refHash"),row);
            }
            for(int i=0;i<previous.length();i++){
                JSONObject row=previous.getJSONObject(i);
                indexCard(old,leg(row)+text(row,"refHash"),row);
            }
            for(JSONObject row:omitted)indexCard(old,leg(row)+text(row,"refHash"),row);
            for(int i=0;i<previous.length();i++){
                JSONObject row=previous.getJSONObject(i);
                String key=leg(row)+text(row,"refHash");
                JSONObject hit=current.get(key);
                if(!row.isNull("refHash") && old.get(key)==row && hit!=null && !oldIds.contains(hit.getString("localId")))
                    hit.put("localId",row.getString("localId"));
                else kept.put(row);
            }
        }
        if(kept.length()==0)next.remove("cardReview");
        else next.put("cardReview",kept);
    }

    // Si lavora sulla lettura candidata. Non cambiare mai gli ID nell'archivio precedente.
    static Set<String> reconcileCard(JSONObject prior,JSONObject next) throws Exception {
        return reconcileCard(prior,next,null);
    }

    static Set<String> reconcileCard(JSONObject prior,JSONObject next,Set<String> held) throws Exception {
        List<JSONObject> before=records(prior), after=records(next);
        Map<String,JSONObject> byRef=new HashMap<>(), byDetails=new HashMap<>(), oldDetails=new HashMap<>();
        Set<String> oldIds=new HashSet<>(), seen=new HashSet<>(), enriched=new HashSet<>();
        Map<String,JSONObject> priorRef=new HashMap<>();
        for(JSONObject row:before){
            oldIds.add(row.getString("localId"));
            String key=row.optString("cardRef",text(row,"refHash"));
            indexCard(priorRef,key,row);
            indexCard(priorRef,datedRef(row,key),row);
            indexCard(oldDetails,cardDetails(row),row);
        }
        // Se una spesa già accantonata riappare, la sola causale non può
        // trasferirle la categoria di un'altra operazione ancora attiva.
        JSONArray review=prior.optJSONArray("cardReview");
        for(int i=0;review!=null && i<review.length();i++){
            JSONObject row=review.getJSONObject(i);
            indexCard(priorRef,row.optString("cardRef",text(row,"refHash")),row);
            indexCard(oldDetails,cardDetails(row),row);
        }
        Window window=new Window(Instant.parse(next.getString("updatedAt")));
        Set<String> recentRefs=new HashSet<>();
        for(JSONObject row:after){
            seen.add(text(row,"localId"));
            indexCard(byDetails,cardDetails(row),row);
            String ref=text(row,"cardRef"), full=text(row,"refHash");
            if(!window.outside(row)){
                recentRefs.add(datedRef(row,ref));
                recentRefs.add(datedRef(row,full));
            }
            if(!ref.isEmpty()){
                indexCard(byRef,ref,row);
                indexCard(byRef,full,row);
                indexCard(byRef,datedRef(row,ref),row);
            }
            indexCard(byRef,datedRef(row,full),row);
        }
        // Un movimento già trasferito nello storico può ricomparire con una
        // data contabile corretta. Non conteggiarlo due volte.
        recentRefs.remove("");
        List<JSONObject> missing=new ArrayList<>(), omitted=new ArrayList<>();
        boolean live=held!=null && prior.has("dailyFrom");
        Invalid firstIssue=null;
        for(JSONObject row:before){
            String local=row.getString("localId");
            String key=row.optString("cardRef",text(row,"refHash"));
            JSONObject hit=byRef.get(key);
            boolean repeated=priorRef.containsKey(key) && priorRef.get(key)==null ||
                    byRef.containsKey(key) && hit==null;
            if(seen.contains(local)){
                if(window.outside(row) && recentRefs.contains(datedRef(row,key)))throw new Invalid("ambiguous");
                // Nella finestra attiva roll ha già abbinato l'intera riga e il
                // numero di copie. Una nuova causale può riutilizzare il riferimento.
                if(live && !window.outside(row))continue;
                if(priorRef.get(key)==row && byRef.containsKey(key)){
                    if(hit==null && !window.outside(row))hit=byRef.get(datedRef(row,key));
                    if(hit==null || !local.equals(hit.opt("localId")))throw new Invalid("ambiguous");
                }
                continue;
            }
            boolean replace=live && !window.outside(row) && text(row,"date").compareTo(window.from)>=0;
            try {
                // CartaBCC può riusare lo stesso riferimento. Un gruppo ripetuto
                // si distingue solo per data, tipo di data, importo con segno e valuta.
                if(repeated || hit==null){
                    String dated=datedRef(row,key);
                    hit=byRef.get(dated);
                    if((repeated || byRef.containsKey(dated)) && (hit==null || priorRef.get(dated)!=row))
                        throw new Invalid("ambiguous");
                }
                if(hit==null){
                    String details=cardDetails(row);
                    if(!details.isEmpty() && byDetails.containsKey(details)){
                        hit=byDetails.get(details);
                        // Non sottrarre con la sola causale il riferimento certo di un'altra riga.
                        if(hit==null || oldDetails.get(details)!=row ||
                                priorRef.containsKey(text(hit,"cardRef")) || priorRef.containsKey(text(hit,"refHash")))
                            throw new Invalid("ambiguous");
                    }
                }
                if(hit==null){
                    if(replace)throw new Invalid("missing");
                    missing.add(row);
                    continue;
                }
                if(oldIds.contains(hit.getString("localId")) || hit.getLong("cents")!=row.getLong("cents")
                        || !hit.getString("currency").equals(row.opt("currency")))
                    throw new Invalid("ambiguous");
                if(!row.isNull("date") && hit.isNull("date"))throw new Invalid("missing");
                if(!row.isNull("date") && !row.get("date").equals(hit.opt("date")) &&
                        !("operazione".equals(hit.opt("dateKind")) && !"operazione".equals(row.opt("dateKind"))))
                    throw new Invalid("ambiguous");
                hit.put("localId",local);
                enriched.add(local);
            } catch(Invalid e){
                if(!replace)throw e;
                if(firstIssue==null)firstIssue=e;
                omitted.add(row);
                held.add(local);
            }
        }

        if(!omitted.isEmpty()){
            // Una risposta vuota o del tutto estranea non può sostituire i movimenti.
            JSONArray rows=next.getJSONArray("transactions");
            boolean overlap=false;
            for(int i=0;i<rows.length();i++)overlap|=oldIds.contains(rows.getJSONObject(i).getString("localId"));
            if(!overlap)throw firstIssue;
        }
        if(live){
            reviewCard(prior,next,omitted,oldIds);
            rememberPairs(prior,next,before);
        }

        // Il filtro della banca può usare la data operazione. Mantieni le righe BOOK
        // al confine o prive di data solo dopo aver risolto tutte le altre corrispondenze.
        if(!missing.isEmpty()){
            Set<Long> added=new HashSet<>();
            for(JSONObject row:after)if(!oldIds.contains(row.getString("localId")))added.add(row.getLong("cents"));
            for(JSONObject row:missing){
                String day=text(row,"date");
                boolean edge=!day.isEmpty() && day.compareTo(window.from)<0 && !window.outside(row)
                        && "operazione".equals(row.opt("dateKind"));
                if(row.isNull("refHash") || !day.isEmpty() && !edge)throw new Invalid("missing");
                if(added.contains(row.getLong("cents")))throw new Invalid("ambiguous");
                next.getJSONArray("transactions").put(row);
            }
        }
        return enriched;
    }

    private static String key(JSONObject r, int sign) {
        return posted(r)+":"+text(r,"currency")+":"+sign*r.optLong("cents");
    }

    private static Map<String,JSONObject> unique(List<JSONObject> rows, int sign) {
        Map<String,JSONObject> index = new HashMap<>();
        for (JSONObject row : rows) {
            String k=key(row,sign);
            index.put(k,index.containsKey(k) ? null : row);
        }
        return index;
    }

    private static boolean verified(JSONObject b, JSONObject t) throws Exception {
        if (b == null || t == null || b.isNull("trConfirmed") || !"EUR".equals(b.opt("currency")) ||
            date(posted(b)).isEmpty()) return false;
        if (!Boolean.TRUE.equals(b.opt("trConfirmed"))) return proof(b,t).equals(b.opt("trConfirmed"));
        // Un vecchio flag è valido solo sul formato TR senza riferimenti e con titolo generico.
        if (!(t.getLong("cents")>0 ? "Accredito" : "Addebito").equals(t.opt("title"))) return false;
        List<String> fields = Arrays.asList("cents","currency","date","bookingDate","dateKind","title","localId");
        for (Iterator<String> it=t.keys(); it.hasNext();) if (!fields.contains(it.next())) return false;
        return true;
    }

    private static boolean unchanged(JSONObject old, JSONObject row) {
        return leg(old).equals(leg(row)) && (!old.has("refHash") ||
            Objects.equals(old.opt("refHash"),row.opt("refHash")) ||
            (row.has("previousHash") && Objects.equals(old.opt("refHash"),row.opt("previousHash"))));
    }

    private static Set<JSONObject> confirmations(JSONObject state, JSONObject newBcc, JSONObject newTr) throws Exception {
        List<JSONObject> before = records(state.optJSONObject("bcc"));
        Set<JSONObject> confirmed = new HashSet<>();
        boolean any = false;
        for (JSONObject row : before) if (row.has("trConfirmed")) { any=true; break; }
        if (!any) return confirmed;
        Map<String,JSONObject> oldB = unique(before,1), oldT = unique(records(state.optJSONObject("tr")),-1);
        boolean reading = newBcc != null;
        Map<String,JSONObject> peers = newTr == null ? oldT : unique(records(newTr),-1);
        List<JSONObject> rows = reading ? records(newBcc) : before;
        Map<String,JSONObject> current = reading ? unique(rows,1) : oldB;
        for (int i=0; i<rows.size(); i++) {
            JSONObject row = rows.get(i);
            String k=key(row,1);
            JSONObject b=oldB.get(k), t=oldT.get(k), peer=peers.get(k);
            boolean valid = current.get(k)!=null && peer!=null && verified(b,t);
            if (!reading) {
                if (valid) confirmed.add(row);
            } else if (row.has("trConfirmed") || valid) {
                JSONObject next = copy(row);
                next.remove("trConfirmed");
                if (valid && unchanged(b,row) && unchanged(t,peer)) next.put("trConfirmed",proof(row,peer));
                rows.set(i,next);
            }
        }
        if (reading) {
            int n=newBcc.getJSONArray("transactions").length();
            newBcc.put("transactions",new JSONArray(rows.subList(0,n)));
            newBcc.put("history",new JSONArray(rows.subList(n,rows.size())));
        }
        return confirmed;
    }

    // Una pagina troncata o una rettifica ambigua non deve far sparire un movimento
    // già classificato. roll ha già mantenuto gli ID delle righe esatte e dello storico.
    private static void preserveHistory(JSONObject prior, JSONObject item) throws Exception {
        Set<String> ids=new HashSet<>();
        for (JSONObject row:records(item))
            if (!ids.add(row.getString("localId"))) throw new Invalid("ambiguous");
        for (JSONObject row:records(prior))
            if (!ids.contains(row.getString("localId"))) throw new Invalid("history");
    }

    static void merge(JSONObject state, String id, JSONObject balances, JSONArray pages, long now) throws Exception {
        check(AisFlow.isAccount(id));
        Instant instant = Instant.ofEpochMilli(now);
        JSONObject prior=state.getJSONObject(id), item=copy(prior);
        boolean connected=id.startsWith("bank") || item.has("kind");
        if (connected && AisFlow.time(text(prior,"updatedAt"))>now) throw new Invalid("history");
        try { item.put("balance",balance(id,balances.getJSONArray("balances"))); }
        catch(Exception e){throw new Invalid("balance");}
        List<JSONObject> fresh;
        try { fresh=readPages(id,pages,connected); }
        catch(Exception e){throw new Invalid("transactions");}
        roll(item,fresh,instant);
        item.put("updatedAt",ISO.format(instant)).put("status","ok").put("blockedUntil",0)
            .put("nextAt",ISO.format(instant.plusSeconds(86400)));
        if (connected && prior.optJSONArray("transactions")!=null) {
            if ("tasca".equals(id)) {
                keepCardGroups(prior,item);
                reconcileCard(prior,item,new HashSet<>());
            } else preserveHistory(prior,item);
        }
        JSONObject bcc = null;
        if ((id.equals("bcc") || id.equals("tr")) && state.optJSONObject("bcc")!=null &&
                state.getJSONObject("bcc").optJSONArray("transactions")!=null) {
            bcc = id.equals("bcc") ? item : copy(state.getJSONObject("bcc"));
            confirmations(state,bcc,id.equals("tr") ? item : null);
        }
        JSONArray rows=item.getJSONArray("transactions");
        for (int i=0; i<rows.length(); i++) rows.getJSONObject(i).remove("previousHash");
        // Nessuna mutazione dello stato originale prima della validazione completa.
        if (bcc != null && bcc != item) state.put("bcc",bcc);
        state.put(id,item);
    }

    static String iban(String value) {
        return value.replaceAll("[\\s-]","").toUpperCase(Locale.ROOT);
    }

    private static long workday(JSONObject row) {
        String d=date(posted(row));
        long amount=row.optLong("cents");
        if (d.isEmpty() || amount==0 || amount < -MAX || amount>MAX ||
            amount!=row.optDouble("cents") || !text(row,"currency").matches("[A-Z]{3}")) return Long.MIN_VALUE;
        long day=LocalDate.parse(d).toEpochDay()+3;
        return Math.floorDiv(day,7L)*5 + Math.min(Math.floorMod(day,7L),4);
    }

    private static final class Group {
        final List<JSONObject> rows = new ArrayList<>();
        int hits;
        JSONObject candidate;
    }

    // Al massimo cinque gruppi di giornate lavorative per ogni riga BCC.
    private static Map<JSONObject,String> match(List<JSONObject> bcc, List<JSONObject> tr, String own,
                                                Set<JSONObject> confirmed) {
        Map<JSONObject,String> result = new HashMap<>();
        Map<String,Group> groups = new HashMap<>();
        boolean known = own.matches("[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}");
        for (JSONObject row : tr) {
            long day=workday(row);
            if (day==Long.MIN_VALUE) continue;
            String k=text(row,"currency")+":"+row.optLong("cents")+":"+day;
            groups.computeIfAbsent(k,ignored -> new Group()).rows.add(row);
        }
        for (JSONObject row : bcc) {
            long day=workday(row);
            if (day==Long.MIN_VALUE) continue;
            String party=iban(text(row,"partyIban"));
            if (!own.isEmpty() && !party.isEmpty() && !own.equals(party)) continue;
            Set<String> codes = new HashSet<>();
            boolean name=false, bankTransfer=false;
            for (String field : new String[]{text(row,"title"),text(row,"description")}) {
                Matcher m=IBAN.matcher(field);
                while (m.find()) codes.add(iban(m.group().replaceFirst("(?i)^IBAN","")));
                name |= TRADE.matcher(field).find();
                bankTransfer |= TRANSFER.matcher(field).find();
            }
            boolean strong=known && (party.equals(own) || (codes.size()==1 && codes.contains(own)));
            boolean reference=strong || codes.contains(own) || name;
            if (!reference && !(party.isEmpty() && codes.isEmpty() && bankTransfer)) continue;
            String prefix=text(row,"currency")+":"+(-row.optLong("cents"))+":";
            int candidates=0;
            Group last=null;
            for (long d=day-2; d<=day+2; d++) {
                Group group=groups.get(prefix+d);
                if (group==null) continue;
                if (reference) group.hits++;
                candidates+=group.rows.size();
                last=group;
            }
            if (last==null) continue;
            boolean sameDate=candidates==1 && posted(row).equals(posted(last.rows.get(0)));
            if (!reference) {
                if (!sameDate) continue;
                last.hits++;
            }
            result.put(row,"possible");
            if (candidates==1 && (strong || sameDate && confirmed.contains(row))) last.candidate=row;
        }
        for (Group group : groups.values()) {
            if (group.hits==0) continue;
            boolean paired=group.hits==1 && group.candidate!=null;
            if (paired) result.put(group.candidate,"matched");
            for (JSONObject row : group.rows) result.put(row,paired ? "matched" : "possible");
        }
        return result;
    }

    static void confirm(JSONObject state, String isoDate, long positiveCents) throws Exception {
        check(isoDate!=null && !date(isoDate).isEmpty() && positiveCents>0 && positiveCents<=MAX);
        List<JSONObject> bcc=records(state.optJSONObject("bcc")), tr=records(state.optJSONObject("tr"));
        JSONObject b=null, t=null;
        for (JSONObject row : bcc) if (isoDate.equals(posted(row)) && "EUR".equals(row.opt("currency")) &&
                Math.abs(row.getLong("cents"))==positiveCents) {
            check(b==null);
            b=row;
        }
        check(b!=null);
        for (JSONObject row : tr) if (key(row,-1).equals(key(b,1))) {
            check(t==null);
            t=row;
        }
        check(t!=null);
        Set<JSONObject> trial=new HashSet<>();
        trial.add(b);
        Map<JSONObject,String> tags=match(bcc,tr,iban(text(state.optJSONObject("tr"),"iban")),trial);
        check("matched".equals(tags.get(b)) && "matched".equals(tags.get(t)));
        b.put("trConfirmed",proof(b,t));
    }

    // La scelta riguarda il pagamento, non gli ID di una singola lettura.
    // Le descrizioni generiche sono ammesse solo per il confronto manuale.
    private static String pairDetails(JSONObject row){
        if(!"EUR".equals(row.opt("currency")) || row.optLong("cents")==0 ||
                date(text(row,"date")).isEmpty() ||
                !Arrays.asList("operazione","contabile","valuta").contains(row.opt("dateKind")))return "";
        String title=text(row,"title").trim();
        if(title.isEmpty())return "";
        return tuple(row.opt("date"),row.opt("dateKind"),row.opt("currency"),row.opt("cents"),title);
    }

    private static Map<String,List<Integer>> cardPairs(List<JSONObject> source){
        Map<String,List<Integer>> groups=new HashMap<>();
        for(int i=0;i<source.size();i++){
            String key=pairDetails(source.get(i));
            if(!key.isEmpty())groups.computeIfAbsent(key,k->new ArrayList<>()).add(i);
        }
        groups.values().removeIf(pair->{
            if(pair.size()!=2)return true;
            JSONObject a=source.get(pair.get(0)), b=source.get(pair.get(1));
            String left=text(a,"localId"), right=text(b,"localId");
            return left.isEmpty() || right.isEmpty() || left.equals(right) || !a.opt("title").equals(b.opt("title"));
        });
        return groups;
    }

    // Con la vecchia carta priva di riferimenti, riconosciamo il modello A,A,B,B,C,C
    // solo su più date e per almeno tre descrizioni distinte, senza data contabile.
    private static Set<String> cardSeries(List<JSONObject> source,Map<String,List<Integer>> pairs){
        String[] starts=new String[source.size()];
        for(Map.Entry<String,List<Integer>> entry:pairs.entrySet()){
            int i=entry.getValue().get(0), j=entry.getValue().get(1);
            JSONObject a=source.get(i), b=source.get(j);
            if(j==i+1 && !cardDetails(a).isEmpty() && "operazione".equals(a.opt("dateKind")) && a.isNull("bookingDate") &&
                    b.isNull("bookingDate") && Objects.equals(a.opt("cardRef"),b.opt("cardRef")))
                starts[i]=entry.getKey();
        }
        Set<String> result=new HashSet<>();
        for(int i=0;i<starts.length;){
            if(starts[i]==null){i++;continue;}
            int start=i;
            Set<String> days=new HashSet<>(), titles=new HashSet<>();
            while(i<starts.length && starts[i]!=null){
                days.add(text(source.get(i),"date"));
                titles.add(text(source.get(i),"title").trim().toLowerCase(Locale.ROOT));
                i+=2;
            }
            if(days.size()>=2 && titles.size()>=3)
                for(int j=start;j<i;j+=2)result.add(starts[j]);
        }
        return result;
    }

    // Entrambe le righe arrivano alla vista. Il portafoglio applica scelte, categorie e vincoli.
    private static void markPairs(JSONObject card,List<JSONObject> source,JSONArray rows) throws Exception {
        Map<String,List<Integer>> pairs=cardPairs(source);
        if(pairs.isEmpty())return;
        Set<String> series=cardSeries(source,pairs);
        JSONObject prior=card.optJSONObject("pairEvidence");
        for(Map.Entry<String,List<Integer>> entry:pairs.entrySet()){
            List<Integer> indices=entry.getValue();
            JSONObject a=source.get(indices.get(0)), b=source.get(indices.get(1));
            String key=digest("tasca",entry.getKey());
            boolean sameRef=!a.isNull("cardRef") && a.get("cardRef").equals(b.opt("cardRef"));
            boolean pattern=series.contains(entry.getKey()) || prior!=null && prior.optBoolean(key);
            boolean auto=!cardDetails(a).isEmpty() && Objects.equals(a.opt("bookingDate"),b.opt("bookingDate")) &&
                    (sameRef || pattern && a.isNull("cardRef") && b.isNull("cardRef") && a.isNull("bookingDate"));
            for(int index:indices)rows.getJSONObject(index).put("duplicateKey",key).put("duplicateAuto",auto);
        }
    }

    // Al cambio di ordine o all'uscita dai 30 giorni la serie può spezzarsi.
    private static void rememberPairs(JSONObject prior,JSONObject next,List<JSONObject> before) throws Exception {
        Set<String> series=cardSeries(before,cardPairs(before));
        if(series.isEmpty())return;
        JSONObject evidence=prior.optJSONObject("pairEvidence");
        evidence=evidence==null?new JSONObject():copy(evidence);
        for(String details:series)evidence.put(digest("tasca",details),true);
        next.put("pairEvidence",evidence);
    }

    static int genericPairs(JSONObject card) throws Exception {
        List<JSONObject> source=records(card);
        int count=0;
        for(List<Integer> pair:cardPairs(source).values())
            if(cardDetails(source.get(pair.get(0))).isEmpty())count++;
        return count;
    }

    // Solo conteggi nel riepilogo USB. Né nomi, né impronte lasciano il telefono.
    static JSONObject pairChecks(JSONObject pc,JSONObject info) throws Exception {
        Set<String> merged=new HashSet<>();
        JSONArray keys=info.getJSONArray("merged");
        for(int i=0;i<keys.length();i++)merged.add(keys.getString(i));
        JSONObject result=new JSONObject().put("pairs",info.getInt("total")).put("merged",merged.size());
        JSONArray accounts=pc.optJSONArray("accounts");
        for(int i=0;accounts!=null && i<accounts.length();i++){
            JSONObject card=accounts.getJSONObject(i);
            if(!"tasca".equals(card.opt("id")))continue;
            Map<String,List<Integer>> previous=cardPairs(records(card));
            int matched=0;
            for(String details:previous.keySet())if(merged.contains(digest("tasca",details)))matched++;
            result.put("original",previous.size()).put("originalMerged",matched);
        }
        return result;
    }

    private static String party(JSONObject row) {
        String number=iban(text(row,"partyIban"));
        return number.isEmpty()?mentionedIban(text(row,"title"),text(row,"description")):number;
    }

    private static String mentionedIban(String title,String description) {
        String number="";
        // La causale può riportare un unico IBAN anche in assenza del campo strutturato.
        for (String field:new String[]{title,description}) {
            Matcher m=IBAN.matcher(field);
            while (m.find()) {
                String found=iban(m.group().replaceFirst("(?i)^IBAN",""));
                if (!number.isEmpty() && !number.equals(found)) return "?";
                number=found;
            }
        }
        return number;
    }

    private static void consider(Map<JSONObject,JSONObject> pairs,Set<JSONObject> ambiguous,
                                  JSONObject row,JSONObject other) {
        JSONObject old=pairs.put(row,other);
        if (old!=null && old!=other) ambiguous.add(row);
    }

    // Serve almeno un IBAN di controparte che identifichi un altro conto in modo
    // univoco. Le due scritture devono avere segni opposti e nessun altro candidato
    // entro due giorni lavorativi. Un IBAN discordante impedisce l'abbinamento.
    private static Map<JSONObject,String> ownTransfers(JSONObject state, Map<String,List<JSONObject>> rows) {
        Map<JSONObject,String> matched=new HashMap<>();
        if (rows.size()<2) return matched;
        Map<String,String> owner=new HashMap<>();
        for (String id:rows.keySet()) {
            String own=iban(text(state.optJSONObject(id),"iban"));
            if (ACCOUNT_IBAN.matcher(own).matches()) owner.put(own,owner.containsKey(own)?null:id);
        }
        if (owner.isEmpty()) return matched;
        Map<JSONObject,String> origin=new HashMap<>(), target=new HashMap<>();
        Map<String,Group> groups=new HashMap<>();
        for (String id:rows.keySet()) for (JSONObject row:rows.get(id)) {
            long day=workday(row);
            if (day==Long.MIN_VALUE || !"EUR".equals(row.opt("currency"))) continue;
            String number=party(row), peer=number.isEmpty()?"":owner.get(number);
            if (peer==null || id.equals(peer)) continue;
            origin.put(row,id);
            if (!peer.isEmpty()) target.put(row,peer);
            String key=id+":"+peer+":"+row.optLong("cents")+":"+day;
            groups.computeIfAbsent(key,k->new Group()).rows.add(row);
        }
        Map<JSONObject,JSONObject> pairs=new HashMap<>();
        Set<JSONObject> ambiguous=new HashSet<>();
        for (Map.Entry<JSONObject,String> entry:target.entrySet()) {
            JSONObject row=entry.getKey();
            long when=workday(row);
            for (String expected:new String[]{"",origin.get(row)}) {
                String prefix=entry.getValue()+":"+expected+":"+(-row.optLong("cents"))+":";
                for (long day=when-2;day<=when+2;day++) {
                    Group group=groups.get(prefix+day);
                    if (group==null) continue;
                    if (group.rows.size()>1) {
                        ambiguous.add(row);
                        if (group.hits++==0) ambiguous.addAll(group.rows);
                        continue;
                    }
                    JSONObject other=group.rows.get(0);
                    consider(pairs,ambiguous,row,other);
                    consider(pairs,ambiguous,other,row);
                }
            }
        }
        for (Map.Entry<JSONObject,JSONObject> pair:pairs.entrySet())
            if (!ambiguous.contains(pair.getKey()) && !ambiguous.contains(pair.getValue()))
                matched.put(pair.getKey(),origin.get(pair.getValue()));
        return matched;
    }

    private static String label(String value,String fallback) {
        String safe=CONTROL.matcher(value).replaceAll(" ").trim();
        safe=IBAN.matcher(safe).replaceAll("[IBAN]");
        safe=safe.replaceAll("(?<![0-9])(?:[0-9][ -]?){8,15}([0-9]{4})(?![0-9])","•••• $1");
        return safe.isEmpty()?fallback:cut(safe,120);
    }

    static JSONObject snapshot(JSONObject state) throws Exception {
        List<String> ids=AisFlow.accountIds(state);
        Map<String,List<JSONObject>> all=new HashMap<>();
        for (String id:ids) all.put(id,records(state.getJSONObject(id)));
        Map<JSONObject,String> peers=ownTransfers(state,all);
        Map<JSONObject,String> tags=new HashMap<>();
        if (all.containsKey("bcc") && all.containsKey("tr") &&
                (!state.getJSONObject("bcc").has("kind") || state.getJSONObject("bcc").optBoolean("legacyProfile")) &&
                (!state.getJSONObject("tr").has("kind") || state.getJSONObject("tr").optBoolean("legacyProfile")))
            tags=match(all.get("bcc"),all.get("tr"),iban(text(state.optJSONObject("tr"),"iban")),
                confirmations(state,null,null));
        JSONArray accounts=new JSONArray();
        for (String id:ids) {
            JSONObject item=state.getJSONObject(id);
            JSONArray rows=new JSONArray();
            List<JSONObject> source=all.get(id);
            for (JSONObject row : source) {
                JSONObject out=new JSONObject(row,new String[]{"localId","cents","currency","date","dateKind"});
                out.put("title",cut(IBAN.matcher(text(row,"title")).replaceAll("[IBAN]"),200));
                if (peers.containsKey(row)) out.put("transfer","matched").put("peer",peers.get(row));
                else if (tags.containsKey(row)) out.put("transfer",tags.get(row)).put("peer",id.equals("bcc") ? "tr" : "bcc");
                rows.put(out);
            }
            if("tasca".equals(id) && item.has("dailyFrom"))markPairs(item,source,rows);
            JSONObject balance=item.optJSONObject("balance");
            String defaultBank="bcc".equals(id)?"BCC":"tasca".equals(id)?"CartaBCC":"tr".equals(id)?"Trade Republic":"";
            String bank=label(text(item,"bank"),defaultBank);
            String kind="tasca".equals(id) || "card".equals(item.opt("kind"))?"card":"account";
            JSONObject account=new JSONObject().put("id",id).put("status",item.optString("status",item.isNull("uid")?"unlinked":"waiting"))
                .put("name",label(text(item,"name"),bank)).put("bank",bank).put("kind",kind)
                .put("balance",balance==null ? JSONObject.NULL : new JSONObject(balance,new String[]{"cents","currency","type","date"}))
                .put("transactions",rows);
            for (String key : new String[]{"updatedAt","validUntil","nextAt"})
                account.put(key,item.isNull(key) ? JSONObject.NULL : item.get(key));
            accounts.put(account);
        }
        return new JSONObject().put("accounts",accounts);
    }
}
