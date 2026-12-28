package it.finmate.core;

import org.json.JSONObject;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

// Il calendario usa il giorno del telefono. La finestra dei movimenti AIS resta in UTC.
final class AisSchedule {
    private AisSchedule() {}

    private static LocalDate day(long instant,ZoneId zone){
        return Instant.ofEpochMilli(instant).atZone(zone).toLocalDate();
    }

    // Alla prima attivazione si è appena letto il conto. Durante un aggiornamento
    // manteniamo invece la prima scadenza futura già concordata con la 2.2.
    static void initialize(JSONObject state,long anchor,ZoneId zone,boolean upgrade) throws Exception {
        for(String id:AisFlow.accountIds(state))
            initializeAccount(state.getJSONObject(id),anchor,zone,upgrade);
    }

    // Dopo il primo tentativo. Un nuovo consenso non azzera il calendario già salvato.
    static void initializeAccount(JSONObject a,long anchor,ZoneId zone) throws Exception {
        initializeAccount(a,anchor,zone,false);
    }

    private static void initializeAccount(JSONObject a,long anchor,ZoneId zone,boolean upgrade) throws Exception {
        if(a.has("dailyFrom"))return;
        LocalDate today=day(anchor,zone);
        long previous=AisFlow.time(a.optString("nextAt"));
        long background=AisFlow.time(a.optString("lastBackgroundAt"));
        boolean scheduled=upgrade && previous>anchor;
        if(scheduled)a.put("carryUntil",previous);
        boolean todayAllowed=scheduled && day(background,zone).isBefore(today);
        a.put("dailyFrom",(todayAllowed?today:today.plusDays(1)).toString());
        align(a,anchor,zone);
    }

    private static boolean accountLimit(JSONObject a){
        return "limited".equals(a.opt("status")) && ("balance".equals(a.opt("phase")) ||
                "transactions".equals(a.opt("phase")));
    }

    // La 2.7.4 non registrava un tentativo manuale fallito. La scadenza meno
    // sei ore è solo un limite superiore, mai un orario da mostrare come lettura.
    static boolean upgrade274(JSONObject a,String id,long installed,ZoneId zone) throws Exception {
        if("tr".equals(id) || !a.has("dailyFrom") || a.has("carryUntil") || a.has("lastAttemptAt"))return false;
        long until=a.optLong("blockedUntil");
        protect(a,id);
        long known=AisFlow.time(a.optString("lastAttemptAt"));
        if(known<=0)return false;
        long bound=Math.min(installed,until-6*AisFlow.HOUR);
        if(accountLimit(a) && until<known+AisFlow.DAY && bound>known)
            a.put("blockedUntil",bound+AisFlow.DAY);
        // La verifica locale fallita ha già una pausa precisa, anche dopo un rinnovo.
        boolean validation="validation".equals(a.opt("phase")) && "data".equals(a.opt("reason"));
        coverDay(a,validation?Math.max(known,bound):known,zone);
        return true;
    }

    // Anche i nuovi conti seguono la pausa prudenziale. TR mantiene il calendario dedicato.
    static void protect(JSONObject a,String id) throws Exception {
        if("tr".equals(id))return;
        if(!a.has("lastAttemptAt") && a.has("dailyFrom")){
            long last=Math.max(AisFlow.time(a.optString("lastAutomaticAt")),AisFlow.time(a.optString("updatedAt")));
            if(last>0)a.put("lastAttemptAt",AisFlow.iso(last));
        }
        // Una quota esaurita sul singolo rapporto può durare più delle sei ore minime.
        if(accountLimit(a) && a.has("lastAttemptAt")){
            long day=AisFlow.time(a.optString("lastAttemptAt"))+AisFlow.DAY;
            a.put("blockedUntil",Math.max(day,a.optLong("blockedUntil")));
        }
    }

    // Solo dopo una risposta già ricevuta e respinta localmente. Non anticipare
    // una pausa della banca, un errore HTTP o un tentativo già ripetuto.
    static boolean retryValidation(JSONObject a,String id,long now){
        long at=AisFlow.time(a.optString("lastAttemptAt"));
        return "tasca".equals(id) && !a.optBoolean("validationRetried") &&
                ("waiting".equals(a.opt("status")) || "error".equals(a.opt("status"))) &&
                "data".equals(a.opt("reason")) && "validation".equals(a.opt("phase")) &&
                at>0 && at<=now && now<at+6*AisFlow.HOUR && a.optLong("blockedUntil")==at+6*AisFlow.HOUR;
    }

    // Anche un tocco o la prima lettura dopo il rinnovo copre il turno odierno.
    static void beginRead(JSONObject a,String id,long now,ZoneId zone) throws Exception {
        if("tr".equals(id))return;
        a.remove("validationRetried");
        a.put("lastAttemptAt",AisFlow.iso(now));
        coverDay(a,now,zone);
    }

    private static void coverDay(JSONObject a,long now,ZoneId zone) throws Exception {
        if(a.has("dailyFrom")){
            String tomorrow=day(now,zone).plusDays(1).toString();
            if(tomorrow.compareTo(a.getString("dailyFrom"))>0)a.put("dailyFrom",tomorrow);
        }
    }

    // La stessa distanza minima vale anche passando dal pulsante al servizio Android.
    static long allowedAt(JSONObject a){
        long allowed=a.optLong("blockedUntil");
        if(a.has("lastAttemptAt"))
            allowed=Math.max(allowed,AisFlow.time(a.optString("lastAttemptAt"))+6*AisFlow.HOUR);
        if(a.optBoolean("verified") && "ok".equals(a.opt("status")))
            allowed=Math.max(allowed,AisFlow.time(a.optString("updatedAt"))+15*60_000L);
        return allowed;
    }

    // Una sola finestra per giorno civile, senza recuperare giorni saltati.
    // Una pausa che scade alle 03:00 lascia comunque come soglia le 08:00.
    static void align(JSONObject a,long now,ZoneId zone) throws Exception {
        if(!a.has("dailyFrom") || a.isNull("uid") || "expired".equals(a.opt("status")))return;
        long wait=Math.max(allowedAt(a),a.optLong("carryUntil"));
        LocalDate from=LocalDate.parse(a.getString("dailyFrom"));
        LocalDate next=day(Math.max(now,wait),zone);
        if(next.isBefore(from))next=from;
        long target=next.atTime(8,0).atZone(zone).toInstant().toEpochMilli();
        a.put("nextAt",AisFlow.iso(Math.max(target,wait)));
    }

    // Da salvare PRIMA del controllo di /application. Anche un errore o un
    // arresto consuma il tentativo del conto. nextAt è una vista ricalcolata.
    static void reserve(JSONObject a,long now,ZoneId zone) throws Exception {
        a.put("dailyFrom",day(now,zone).plusDays(1).toString())
                .put("lastAutomaticAt",AisFlow.iso(now));
        a.remove("carryUntil");
    }
}
