package it.finmate.core;

import android.net.Uri;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.IOException;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Set;
import java.util.UUID;

interface AisRemote {
    JSONObject call(String path, JSONObject body, boolean interactive) throws Exception;
}

// Le funzioni di consenso qui sotto restano del simulatore. La lettura è comune
// ai rapporti di prova e a quelli autorizzati nella versione personale.
final class AisFlow {
    static final String[] IDS = {"bcc","tasca","tr"};
    static final String REDIRECT="it.finmate.sandbox://ais/return";
    static final String HTTPS="https://local.finmate.invalid/auth_redirect";
    static final long HOUR=3600000L, DAY=24*HOUR;
    static final String MOCK="Mock ASPSP";
    static String iso(long t) { return Instant.ofEpochMilli(t).toString(); }
    static String day(long t) { return Instant.ofEpochMilli(t).atZone(ZoneOffset.UTC).toLocalDate().toString(); }
    static long time(String v) {
        try { return Instant.parse(v).toEpochMilli(); } catch(Exception e) {return 0;}
    }
    static void require(boolean valid) throws IOException {
        if(!valid)throw new IOException("Dati di prova non verificati");
    }
    static boolean isAccount(String id) {
        return "bcc".equals(id) || "tasca".equals(id) || "tr".equals(id)
                || id!=null && id.matches("bank[0-9a-f]{16}");
    }
    static void account(String id) throws IOException {
        require(isAccount(id));
    }
    // Mantiene l'ordine del vecchio registro senza inventare i profili assenti.
    static List<String> accountIds(JSONObject state) {
        List<String> ids=new ArrayList<>();
        if(state==null)return ids;
        for(String id:IDS)if(state.optJSONObject(id)!=null)ids.add(id);
        for(Iterator<String> it=state.keys();it.hasNext();){
            String id=it.next();
            if(id.startsWith("bank") && isAccount(id) && state.optJSONObject(id)!=null)ids.add(id);
        }
        return ids;
    }
    static boolean has(JSONArray a,String value){
        if(a!=null)for(int i=0;i<a.length();i++)if(value.equals(a.opt(i)))return true;
        return false;
    }
    static String check(AisRemote api) throws Exception {
        JSONObject app=api.call("/application",null,false);
        require("SANDBOX".equals(app.opt("environment")) && Boolean.TRUE.equals(app.opt("active"))
                && has(app.optJSONArray("services"),"AIS"));
        JSONArray urls=app.getJSONArray("redirect_urls");
        if(has(urls,REDIRECT))return REDIRECT;
        require(has(urls,HTTPS));
        return HTTPS;
    }
    static final class AuthError extends IOException {
        final String stage;
        AuthError(String stage,String message){super(message);this.stage=stage;}
    }

    // Confronta l'autorità intera. Niente credenziali, suffissi arbitrari o porte diverse da HTTPS.
    static String authHost(String url) throws AuthError {
        Uri target=Uri.parse(url);
        String authority=target.getEncodedAuthority();
        if(url.length()>8192 || !"https".equalsIgnoreCase(target.getScheme()) || authority==null
                || url.indexOf('\\')>=0 || url.codePoints().anyMatch(c->c<=32 || c==127)
                || !authority.matches("[a-zA-Z0-9.:-]+") || !authority.matches("(?i)(auth|tilisy)(-sandbox)?[.]enablebanking[.]com(:443)?")){
            String host=target.getHost();
            String hint=host!=null && host.matches("[a-z0-9.-]{1,60}[.]enablebanking[.]com")?" ("+host+")":"";
            throw new AuthError("AUTH_ORIGIN"+hint,"Indirizzo di autorizzazione non riconosciuto"+hint+". Apertura bloccata.");
        }
        return target.getHost().toLowerCase(java.util.Locale.ROOT);
    }

    static String start(AisRemote api,JSONObject state,String id,long now) throws Exception {
        if(!"all".equals(id))account(id);
        JSONObject previous=state.optJSONObject("pending");
        if(previous!=null && now<previous.getLong("expires"))
            throw new AuthError("AUTH_PENDING","C’è già una richiesta in corso. Completala oppure annullala prima di riprovare.");
        String redirect=check(api), nonce=UUID.randomUUID().toString();
        JSONObject access=new JSONObject().put("balances",true).put("transactions",true)
                .put("transactions_extended_history",false).put("valid_until",iso(now+7*DAY));
        JSONObject body=new JSONObject().put("state",nonce).put("redirect_url",redirect)
                .put("aspsp",new JSONObject().put("name",MOCK).put("country","IT"))
                .put("access",access).put("psu_type","personal");
        Object value=api.call("/auth",body,true).opt("url");
        if(!(value instanceof String) || ((String)value).isEmpty())
            throw new AuthError("AUTH_URL","Enable Banking non ha restituito il link di autorizzazione. Riprova.");
        String url=(String)value;
        String host=authHost(url);
        state.put("pending",new JSONObject().put("id",id).put("redirect",redirect).put("host",host)
                .put("state",nonce).put("expires",now+15*60000));
        return url;
    }

    // Convalida prima dello scambio. Su disco il nonce viene consumato prima della richiesta.
    static JSONObject consume(JSONObject state,Uri uri,long now) throws Exception {
        JSONObject p=state.getJSONObject("pending");
        String base=p.getString("redirect");
        require((base.equals(REDIRECT)||base.equals(HTTPS)) && uri!=null && uri.isHierarchical()
                && uri.getFragment()==null && uri.toString().startsWith(base+"?")
                && uri.toString().length()<=8192 && now<p.getLong("expires")
                && uri.getQueryParameters("state").size()==1
                && p.getString("state").equals(uri.getQueryParameter("state")));
        String id=p.getString("id");
        if(!"all".equals(id))account(id);
        if(!uri.getQueryParameters("error").isEmpty()){
            require(uri.getQueryParameters("error").size()==1 && uri.getQueryParameters("code").isEmpty());
            state.remove("pending");
            String error=uri.getQueryParameter("error");
            if("access_denied".equals(error)){
                String reason=uri.getQueryParameter("error_description");
                if("Denied data sharing consent".equals(reason))
                    throw new AuthError("AUTH_SHARING","Condivisione dei dati di prova non confermata.");
                if("Cancelled by user".equals(reason))
                    throw new AuthError("AUTH_CANCELLED","Autorizzazione interrotta nel simulatore.");
                throw new AuthError("AUTH_DENIED","Accesso negato dal simulatore.");
            }
            if(error==null || !error.matches("invalid_request|unauthorized_client|unsupported_response_type|invalid_scope|server_error|temporarily_unavailable"))
                error="unknown";
            throw new AuthError("AUTH_RETURN "+error,"Il simulatore ha restituito un errore ("+error+"). Avvia una nuova richiesta.");
        }
        String code=uri.getQueryParameter("code");
        require(uri.getQueryParameters("code").size()==1
                && code!=null && !code.trim().isEmpty() && code.length()<=4096);
        state.remove("pending");
        return new JSONObject().put("id",id).put("code",code);
    }
    static void finish(AisRemote api,JSONObject state,Uri uri,long now) throws Exception {
        exchange(api,state,consume(state,uri,now),now);
    }
    static void exchange(AisRemote api,JSONObject state,JSONObject claim,long now) throws Exception {
        String id=claim.getString("id");
        boolean all="all".equals(id);
        if(!all)account(id);
        JSONObject session=api.call("/sessions",new JSONObject().put("code",claim.getString("code")),true);
        long expiry=sessionExpiry(session,now,false);
        JSONArray entries=session.getJSONArray("accounts");
        if(all)attachAll(state,entries,expiry,now);
        else attach(state,id,entries,expiry,now);
    }

    private static long sessionExpiry(JSONObject session,long now,boolean restore) throws Exception {
        JSONObject bank=session.getJSONObject("aspsp");
        long expiry=time(session.getJSONObject("access").getString("valid_until"));
        require(MOCK.equals(bank.opt("name")) && "IT".equals(bank.opt("country"))
                && "personal".equals(session.opt("psu_type")) && expiry>now
                && "AUTHORIZED".equals(session.optString("status",restore?"":"AUTHORIZED")));
        return expiry;
    }

    // Pubblica la terna solo se ogni identità è univoca. Nessun aggiornamento parziale.
    private static void attachAll(JSONObject state,JSONArray entries,long expiry,long now) throws Exception {
        if(entries.length()!=IDS.length)throw new AuthError("AUTH_COUNT","Servono i tre conti sintetici. Autorizzali tutti in Mock ASPSP.");
        JSONObject verified=new JSONObject(state.toString());
        for(String profile:IDS)attach(verified,profile,entries,expiry,now);
        for(String profile:IDS)state.put(profile,verified.getJSONObject(profile));
    }

    // Solo GET. La sessione già autorizzata espone gli UID separatamente dai dettagli.
    static void restore(AisRemote api,JSONObject state,String sessionId,long now) throws Exception {
        require(sessionId!=null && sessionId.matches("(?i)[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}"));
        for(String id:IDS)require(!state.has(id));
        JSONObject pending=state.optJSONObject("pending");
        require(pending==null || pending.getLong("expires")<=now);
        check(api);
        JSONObject session=api.call("/sessions/"+sessionId,null,true);
        long expiry=sessionExpiry(session,now,true);
        JSONArray ids=session.getJSONArray("accounts"), data=session.getJSONArray("accounts_data");
        require(ids.length()==IDS.length && data.length()==IDS.length);
        Set<String> uids=new HashSet<>(), hashes=new HashSet<>();
        for(int i=0;i<ids.length();i++){
            String uid=ids.getString(i);
            require(UUID.fromString(uid).toString().equalsIgnoreCase(uid) && uids.add(uid.toLowerCase(java.util.Locale.ROOT)));
        }
        for(int i=0;i<data.length();i++){
            JSONObject row=data.getJSONObject(i);
            require(uids.remove(row.getString("uid").toLowerCase(java.util.Locale.ROOT))
                    && row.opt("identification_hash") instanceof String);
            String hash=row.getString("identification_hash");
            require(!hash.trim().isEmpty() && hashes.add(hash));
        }
        JSONArray entries=new JSONArray();
        for(int i=0;i<data.length();i++){
            JSONObject row=data.getJSONObject(i);
            String uid=row.getString("uid"), hash=row.getString("identification_hash");
            JSONObject a=api.call("/accounts/"+uid+"/details",null,true);
            require((!a.has("uid") || uid.equals(a.opt("uid")))
                    && (!a.has("identification_hash") || hash.equals(a.opt("identification_hash"))));
            entries.put(new JSONObject(a.toString()).put("uid",uid).put("identification_hash",hash));
        }
        attachAll(state,entries,expiry,now);
        state.remove("pending");
    }

    private static void attach(JSONObject state,String id,JSONArray entries,long expiry,long now) throws Exception {
        JSONObject previous=state.optJSONObject(id), selected=null;
        boolean renewal=previous!=null && previous.has("hash");
        String iban="";
        for(int i=0;i<entries.length();i++){
            JSONObject a=entries.getJSONObject(i);
            if(!"EUR".equals(a.opt("currency")))continue;
            if(!(a.opt("identification_hash") instanceof String))continue;
            String hash=a.getString("identification_hash");
            if(hash.trim().isEmpty() || (renewal && !hash.equals(previous.getString("hash"))))continue;
            String number=accountIban(a), profile=mockProfile(a,hash,number);
            // Per una prima scelta multipla il profilo richiesto deve essere identificabile.
            if(profile==null ? entries.length()>1 && !renewal : !id.equals(profile))continue;
            require(selected==null);
            selected=a;
            iban=number;
        }
        require(selected!=null);
        String uid=selected.getString("uid"), hash=selected.getString("identification_hash");
        require(UUID.fromString(uid).toString().equalsIgnoreCase(uid));
        // Impedisce di sommare lo stesso conto simulato in più riquadri.
        for(String other:IDS)if(!other.equals(id) && state.has(other)){
            JSONObject existing=state.getJSONObject(other);
            require(!hash.equals(existing.opt("hash")) && !uid.equalsIgnoreCase(existing.optString("uid","")));
        }
        JSONObject next=previous==null?new JSONObject():new JSONObject(previous.toString());
        next.put("uid",uid).put("hash",hash).put("validUntil",iso(expiry)).put("status","waiting")
                .put("nextAt",iso(Math.max(now,next.optLong("blockedUntil",0))));
        if("tr".equals(id)){
            if(iban.matches("[A-Z]{2}[0-9]{2}[0-9A-Z]{11,30}"))next.put("iban",iban);
            else if(!renewal)next.remove("iban");
        }
        state.put(id,next);
    }

    static String accountIban(JSONObject a) throws Exception {
        JSONObject number=a.optJSONObject("account_id");
        String iban=number==null || number.isNull("iban")?"":AisLedger.iban(number.optString("iban"));
        JSONArray numbers=a.optJSONArray("all_account_ids");
        if(numbers!=null)for(int j=0;j<numbers.length();j++){
            JSONObject n=numbers.getJSONObject(j);
            if(!"IBAN".equals(n.opt("scheme_name")) || n.isNull("identification"))continue;
            String other=AisLedger.iban(n.optString("identification"));
            if(other.isEmpty())continue;
            require(iban.isEmpty() || iban.equals(other));
            iban=other;
        }
        return iban;
    }

    // Identità sintetiche di tests/mock-aspsp.mjs. Tutti gli indizi noti devono concordare.
    private static String mockProfile(JSONObject a,String hash,String iban) throws IOException {
        String name=a.optString("name","").trim(), profile=null;
        for(String id:IDS){
            String expected="bcc".equals(id)?"IT54F0000000000MOCK00000001":
                "tasca".equals(id)?"IT63G0000000000MOCK00000002":"IT72H0000000000MOCK00000003";
            if(("Prova "+id).equalsIgnoreCase(name) || ("mock-"+id).equals(hash)
                    || has(a.optJSONArray("identification_hashes"),"mock-"+id) || expected.equals(iban)){
                require(profile==null);
                profile=id;
            }
        }
        return profile;
    }
    static boolean update(AisRemote api,JSONObject state,String id,long now,boolean interactive) throws Exception {
        account(id);
        JSONObject item=state.optJSONObject(id);
        if(item==null || item.isNull("uid") || "expired".equals(item.opt("status")))return false;
        if(time(item.optString("validUntil"))<=now){
            item.put("status","expired").put("verified",false).remove("nextAt");
            return true;
        }
        long next=time(item.optString("nextAt"));
        if(item.optLong("blockedUntil",0)>now || (!interactive && next>now))return false;
        String phase="balance";
        try {
            String prefix="/accounts/"+item.getString("uid");
            JSONObject balances=api.call(prefix+"/balances",null,interactive);
            phase="transactions";
            String path=prefix+"/transactions?date_from="+day(now-29*DAY)+"&date_to="+day(now)+"&transaction_status=BOOK";
            JSONArray pages=new JSONArray();
            Set<String> seen=new HashSet<>();
            String more="";
            int size=0;
            do {
                require(pages.length()<20);
                JSONObject page=api.call(path+more,null,interactive);
                size+=page.toString().length();
                require(size<=Snapshot.LIMIT);
                pages.put(page);
                if(page.isNull("continuation_key")) break;
                String key=page.getString("continuation_key");
                if(key.isEmpty())break;
                require(key.length()<=4096 && seen.add(key));
                more="&continuation_key="+Uri.encode(key);
            } while(true);
            phase="validation";
            AisLedger.merge(state,id,balances,pages,now);
            JSONObject updated=state.getJSONObject(id);
            updated.put("verified",true);
            updated.remove("reason");
            updated.remove("phase");
            updated.remove("detail");
        } catch(Exception e) {
            failed(item,e,now,phase);
        }
        return true;
    }
    static void failed(JSONObject item,Exception e,long now) throws Exception {
        failed(item,e,now,"application");
    }

    // Codici locali chiusi. Nessun testo o identificativo della risposta AIS entra nel pannello.
    static void failed(JSONObject item,Exception e,long now,String phase) throws Exception {
        item.remove("detail");
        if(e instanceof AisLedger.Invalid)item.put("detail",((AisLedger.Invalid)e).detail);
        else if("validation".equals(phase))item.put("detail","format");
        AisApi.Failure f=e instanceof AisApi.Failure?(AisApi.Failure)e:null;
        String code=f==null?"":f.code;
        boolean limited=f!=null && f.limited();
        if(!limited && code.matches("(EXPIRED|REVOKED|INVALID|CLOSED)_SESSION|SESSION_DOES_NOT_EXIST")){
            item.put("status","expired").put("verified",false).put("blockedUntil",0).put("nextAt",JSONObject.NULL);
            item.remove("reason");
            item.remove("phase");
            return;
        }
        String reason;
        if(limited)reason="rate";
        else if("NETWORK_ERROR".equals(code))reason="network";
        else if(code.startsWith("PSU_HEADER_"))reason="headers";
        else if("ASPSP_PSU_ACTION_REQUIRED".equals(code))reason="action";
        else if("KEY_UNAVAILABLE".equals(code) || e instanceof AuthError)reason="application";
        else if(f==null || "INVALID_RESPONSE".equals(code))reason="data";
        else reason="service";
        // La pausa minima riguarda anche il pulsante manuale.
        boolean beforeBalance="application".equals(phase) || "balance".equals(phase);
        long delay="network".equals(reason) && beforeBalance && f!=null && f.status<=0 ? HOUR : 6*HOUR;
        long until=Math.max(now+delay,f==null?0:f.retryAt);
        item.put("status",limited?"limited":"error").put("reason",reason)
                .put("phase",phase).put("blockedUntil",until).put("nextAt",iso(until));
    }
    private AisFlow(){}
}
