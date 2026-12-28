package it.finmate.core;

import android.net.Uri;
import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

// I codici di autorizzazione, le identità bancarie e i token restano nel livello nativo.
final class PersonalAis {
    static final String HTTPS="https://finmate.invalid/auth_redirect";
    static final String PORTAL="https://enablebanking.com/cp/applications";
    static final String CONSENTS="https://enablebanking.com/data-sharing-consents/";
    static final String CATALOG="/aspsps?country=IT&psu_type=personal&service=AIS";
    static final long TTL=15*60_000L;

    static String bank(String id) throws AisFlow.AuthError {
        if("bcc".equals(id))return "BCC ravennate forlivese e imolese";
        if("tasca".equals(id))return "CartaBCC";
        if("tr".equals(id))return "Trade Republic";
        throw invalid();
    }
    private static AisFlow.AuthError invalid(){
        return new AisFlow.AuthError("PERSONAL_ACCOUNT","Impossibile verificare il conto. Lo storico è invariato.");
    }

    private static boolean uuid(String value){
        return value.matches("(?i)[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}");
    }

    private static String hash(JSONObject item,String field) throws Exception {
        Object value=item.opt(field);
        if(!(value instanceof String) || !((String)value).matches("[^\\s\\p{Cntrl}]{1,4096}"))throw invalid();
        return (String)value;
    }

    static String check(AisRemote api) throws Exception {
        JSONObject app=api.call("/application",null,false);
        if(!"PRODUCTION".equals(app.opt("environment")) || !Boolean.TRUE.equals(app.opt("active"))
                || !AisFlow.has(app.optJSONArray("services"),"AIS")
                || !AisFlow.has(app.optJSONArray("redirect_urls"),HTTPS))
            throw new AisFlow.AuthError("PERSONAL_APP","Verifica applicazione personale, accesso AIS e indirizzo di ritorno.");
        return HTTPS;
    }


    static JSONObject catalog(AisRemote api) throws Exception {
        JSONArray list=api.call(CATALOG,null,false).getJSONArray("aspsps");
        JSONObject out=new JSONObject();
        for(int i=0;i<list.length();i++){
            JSONObject row=list.getJSONObject(i);
            String name=row.optString("name","");
            long seconds=row.optLong("maximum_consent_validity");
            if(!"IT".equals(row.opt("country")) || !AisFlow.has(row.optJSONArray("psu_types"),"personal")
                || row.optBoolean("sandbox") || row.optJSONObject("sandbox")!=null || seconds<120
                || name.trim().isEmpty() || name.length()>220 || name.matches(".*\\p{Cntrl}.*"))continue;
            out.put(name,Math.min(seconds,180L*86400));
        }
        if(out.length()==0)throw new AisFlow.AuthError("EMPTY_CATALOG","Catalogo non disponibile.");
        return out;
    }

    static String start(AisRemote api,JSONObject state,String name,String id,long seconds,long now) throws Exception {
        if(state.has("pending") || state.has("choice") || seconds<120 || seconds>180L*86400)throw invalid();
        if(id!=null){
            AisFlow.account(id);
            if(!name.equals(state.getJSONObject(id).opt("bank")))throw invalid();
        }
        String nonce=UUID.randomUUID().toString();
        long validity=seconds-Math.min(86400,seconds/20);
        JSONObject access=new JSONObject().put("balances",true).put("transactions",true)
                .put("transactions_extended_history",false).put("valid_until",AisFlow.iso(now+validity*1000));
        JSONObject body=new JSONObject().put("state",nonce).put("redirect_url",check(api))
                .put("aspsp",new JSONObject().put("name",name).put("country","IT"))
                .put("access",access).put("psu_type","personal").put("language","it");
        Object link=api.call("/auth",body,true).opt("url");
        if(!(link instanceof String))throw new AisFlow.AuthError("AUTH_URL","Link di autorizzazione assente.");
        String host=AisFlow.authHost((String)link);
        if(!"auth.enablebanking.com".equals(host) && !"tilisy.enablebanking.com".equals(host))
            throw new AisFlow.AuthError("AUTH_ORIGIN","Indirizzo di autorizzazione non consentito.");
        state.put("pending",new JSONObject().put("id",id).put("bank",name).put("redirect",HTTPS)
                .put("state",nonce).put("expires",now+TTL));
        return (String)link;
    }

    // Il chiamante salva la rimozione del nonce prima di invocare exchange.
    static JSONObject consume(JSONObject state,Uri uri,long now) throws Exception {
        JSONObject pending=state.optJSONObject("pending");
        if(pending==null || !HTTPS.equals(pending.opt("redirect")) || now>=pending.optLong("expires")
                || uri==null || !uri.isHierarchical() || uri.getFragment()!=null
                || !uri.toString().startsWith(HTTPS+"?") || uri.toString().length()>8192
                || uri.getQueryParameters("state").size()!=1
                || !pending.getString("state").equals(uri.getQueryParameter("state")))
            throw new AisFlow.AuthError("AUTH_RETURN","Ritorno non valido o scaduto.");
        if(!uri.getQueryParameters("error").isEmpty()){
            state.remove("pending");
            throw new AisFlow.AuthError("AUTH_DENIED","Autorizzazione non completata. Lo storico è invariato.");
        }
        String code=uri.getQueryParameter("code");
        if(uri.getQueryParameters("code").size()!=1 || code==null || code.trim().isEmpty() || code.length()>4096)
            throw new AisFlow.AuthError("AUTH_CODE","Codice di autorizzazione assente o non valido.");
        state.remove("pending");
        return new JSONObject(pending,new String[]{"id","bank"}).put("code",code);
    }

    // La corrispondenza si basa sugli identificativi del rapporto, mai sulla posizione.
    static Set<String> hashes(JSONObject a,String primary) throws Exception {
        Set<String> all=new HashSet<>();
        all.add(hash(a,primary));
        JSONArray values=a.optJSONArray("identification_hashes");
        for(int i=0;values!=null && i<values.length();i++){
            String h=values.getString(i);
            if(h.matches("[^\\s\\p{Cntrl}]{1,4096}"))all.add(h);
        }
        return all;
    }

    private static String identity(JSONObject state,JSONObject item) throws Exception {
        String found=null;
        Set<String> tags=hashes(item,"hash");
        for(String id:AisFlow.accountIds(state)){
            JSONObject previous=state.getJSONObject(id);
            boolean same=!java.util.Collections.disjoint(tags,hashes(previous,"hash"));
            if(!same){
                // Una nuova sessione può cambiare UID. Un IBAN già presente con identità
                // discordante va verificato, senza duplicare il saldo o fondere gli storici.
                if(item.getString("uid").equalsIgnoreCase(previous.optString("uid","")) ||
                    ("account".equals(item.opt("kind")) && "account".equals(previous.opt("kind"))
                     && !item.isNull("iban") && item.getString("iban").equals(previous.opt("iban"))))
                    throw invalid();
                continue;
            }
            if(found!=null || !item.getString("bank").equals(previous.opt("bank")) ||
                !item.getString("kind").equals(previous.opt("kind")) ||
                (!item.isNull("iban") && !previous.isNull("iban") && !item.getString("iban").equals(previous.opt("iban"))))
                throw invalid();
            found=id;
        }
        return found;
    }

    private static String maskedSuffix(JSONObject a) {
        java.util.List<String> values=new java.util.ArrayList<>();
        JSONObject number=a.optJSONObject("account_id");
        if(number!=null && number.optJSONObject("other")!=null)
            values.add(number.optJSONObject("other").optString("identification"));
        JSONArray identifiers=a.optJSONArray("all_account_ids");
        for(int i=0;identifiers!=null && i<identifiers.length();i++){
            JSONObject field=identifiers.optJSONObject(i);
            if(field!=null)values.add(field.optString("identification"));
        }
        for(String key:new String[]{"product","details","name"})values.add(a.optString(key));
        java.util.regex.Pattern mask=java.util.regex.Pattern.compile("[*xX•]{2,}(\\d{4})(?!\\d)");
        for(String field:values){
            java.util.regex.Matcher m=mask.matcher(field.replaceAll("[\\s-]",""));
            if(m.find())return m.group(1);
        }
        return "";
    }

    static void exchange(AisRemote api,JSONObject state,JSONObject claim,long now) throws Exception {
        if(state.has("pending") || state.has("choice"))throw invalid();
        String bank=claim.getString("bank");
        JSONObject session=api.call("/sessions",new JSONObject().put("code",claim.getString("code")),true);
        JSONObject provider=session.getJSONObject("aspsp");
        long expiry=AisFlow.time(session.getJSONObject("access").getString("valid_until"));
        if(!bank.equals(provider.opt("name")) || !"IT".equals(provider.opt("country"))
                || !"personal".equals(session.opt("psu_type")) || expiry<=now
                || session.has("status") && !"AUTHORIZED".equals(session.opt("status")))throw invalid();
        String sessionId=session.isNull("session_id")?null:session.getString("session_id");
        if(sessionId!=null && !uuid(sessionId))throw invalid();
        JSONArray entries=session.getJSONArray("accounts"), choices=new JSONArray();
        Set<String> seen=new HashSet<>(), uids=new HashSet<>(), matches=new HashSet<>();
        Set<String> names=new HashSet<>(), numbers=new HashSet<>();
        for(String id:AisFlow.accountIds(state))names.add(state.getJSONObject(id).optString("name"));
        boolean anyAuthorized=false;
        for(int i=0;i<entries.length();i++){
            JSONObject a=entries.getJSONObject(i);
            if(a.isNull("uid"))continue; // In modalità limitata i rapporti esclusi possono non avere UID.
            anyAuthorized=true;
            String currency=a.isNull("currency")?"XXX":a.getString("currency");
            if(!"EUR".equals(currency) && !"XXX".equals(currency))continue;
            String uid=a.getString("uid").toLowerCase(Locale.ROOT);
            if(!uuid(uid) || !uids.add(uid))throw invalid();
            String key=hash(a,"identification_hash");
            Set<String> all=hashes(a,"identification_hash");
            if(!java.util.Collections.disjoint(seen,all))throw invalid();
            seen.addAll(all);
            String iban=AisFlow.accountIban(a);
            if(!iban.isEmpty() && !iban.matches("[A-Z]{2}[0-9]{2}[0-9A-Z]{11,30}"))throw invalid();
            boolean card="CARD".equals(a.opt("cash_account_type"));
            if(!card && !iban.isEmpty() && !numbers.add(iban))throw invalid();
            String tail=card?maskedSuffix(a):"";
            if(tail.isEmpty() && !iban.isEmpty())tail=iban.substring(iban.length()-4);
            String label=bank+" · "+(card?"Carta":"Conto")+(tail.isEmpty()?" "+(i+1):" ••"+tail);
            JSONObject candidate=new JSONObject().put("hash",key).put("identification_hashes",new JSONArray(all))
                    .put("bank",bank).put("kind",card?"card":"account").put("name",label)
                    .put("uid",uid).put("sessionId",sessionId).put("validUntil",AisFlow.iso(expiry));
            if(!iban.isEmpty())candidate.put("iban",iban);
            String existing=identity(state,candidate);
            if(existing!=null && !matches.add(existing))throw invalid();
            if(claim.has("id") && !claim.getString("id").equals(existing))continue;
            if(existing!=null){
                candidate.put("name",state.getJSONObject(existing).optString("name",label));
            } else {
                String unique=label;
                int count=1;
                while(!names.add(unique))unique=label+" ("+(++count)+")";
                candidate.put("name",unique);
                if("CACC".equals(a.opt("cash_account_type")) &&
                        (a.isNull("product") || "CHECKING_ACCOUNT".equals(a.opt("product"))))candidate.put("checking",true);
            }
            choices.put(candidate.put("existing",existing));
        }
        if(choices.length()==0){
            if(claim.has("id") && anyAuthorized)throw invalid();
            throw new AisFlow.AuthError(!anyAuthorized?"NOT_LINKED":"NO_EUR","Nessun conto leggibile.");
        }
        state.put("choice",new JSONObject().put("items",choices).put("expires",Math.min(expiry,now+TTL)));
    }

    private static String localId(JSONObject state,JSONObject item) throws Exception {
        String bank=item.getString("bank");
        boolean card="card".equals(item.getString("kind"));
        for(String special:AisFlow.IDS)
            if(!state.has(special) && bank(special).equals(bank) && card=="tasca".equals(special)
                    && (!"tr".equals(special) || item.optBoolean("checking")))return special;
        String id="bank"+SyncProvider.sha(item.getString("hash").getBytes(java.nio.charset.StandardCharsets.UTF_8)).substring(0,16);
        if(state.has(id))throw invalid();
        return id;
    }

    static java.util.List<String> select(JSONObject state,JSONArray indices,long now) throws Exception {
        JSONObject choice=state.getJSONObject("choice");
        JSONArray items=choice.getJSONArray("items");
        if(now>=choice.getLong("expires") || indices.length()==0 || indices.length()>items.length())throw invalid();
        java.util.List<String> ids=new java.util.ArrayList<>();
        for(int i=0;i<indices.length();i++){
            if(!(indices.get(i) instanceof Integer))throw invalid();
            JSONObject candidate=items.getJSONObject(indices.getInt(i));
            String match=identity(state,candidate);
            if(!java.util.Objects.equals(match,candidate.opt("existing")))throw invalid();
            String id=match==null?localId(state,candidate):match;
            if(ids.contains(id))throw invalid();
            JSONObject account=match==null?new JSONObject():state.getJSONObject(id);
            if(match!=null){
                Set<String> aliases=hashes(account,"hash");
                aliases.addAll(hashes(candidate,"hash"));
                candidate.put("identification_hashes",new JSONArray(aliases));
            }
            for(String field:new String[]{"hash","identification_hashes","uid","bank","kind","name","validUntil","sessionId"})
                account.put(field,candidate.opt(field));
            if(candidate.has("iban"))account.put("iban",candidate.getString("iban"));
            AisSchedule.protect(account,id);
            awaitReading(account,now);
            state.put(id,account);
            ids.add(id);
        }
        state.remove("choice");
        return ids;
    }

    // Il rinnovo cambia l'UID ma non azzera i limiti relativi al rapporto.
    static void awaitReading(JSONObject item,long now) throws Exception {
        long until=item.optLong("blockedUntil");
        boolean paused=until>now;
        if(!paused){item.remove("reason");item.remove("phase");item.remove("detail");}
        else if("limited".equals(item.opt("status")))item.put("reason","rate");
        else if(!item.has("reason"))item.put("reason","unknown");
        item.put("verified",false).put("status",paused && "rate".equals(item.opt("reason"))?"limited":"waiting")
                .put("nextAt",AisFlow.iso(Math.max(now,until)));
    }

    static boolean due(JSONObject state,String id,long now){
        return ready(state,id,now,false);
    }

    private static boolean ready(JSONObject state,String id,long now,boolean interactive){
        JSONObject item=state.optJSONObject(id), pending=state.optJSONObject("pending");
        if(item==null || item.isNull("uid") || "expired".equals(item.opt("status"))
                || pending!=null && pending.optLong("expires")>now)return false;
        return AisFlow.time(item.optString("validUntil"))<=now || item.optLong("blockedUntil")<=now
                && (interactive || AisFlow.time(item.optString("nextAt"))<=now);
    }

    private PersonalAis(){}
}
