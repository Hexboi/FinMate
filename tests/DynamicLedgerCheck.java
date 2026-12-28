package it.finmate.core;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Instant;
import java.time.ZoneOffset;

// Solo risposte AIS sintetiche. Nessun accesso al telefono o alla rete.
final class DynamicLedgerCheck {
    private static final String A="bank0000000000000001", B="bankffffffffffffffff";
    private static final String LEFT="DE00000000000000000001", RIGHT="DE00000000000000000002";
    private static final long NOW=Instant.parse("2026-03-30T12:00:00Z").toEpochMilli();

    private static void check(boolean ok,String message) {
        if (!ok) throw new AssertionError(message);
    }

    private static JSONObject account(String number,String name) throws Exception {
        return new JSONObject().put("hash","privato-"+name).put("uid","00000000-0000-4000-8000-00000000000"+number.substring(number.length()-1))
            .put("name",name).put("bank","Banca di prova").put("kind","account").put("iban",number)
            .put("validUntil",AisFlow.iso(NOW+90*AisFlow.DAY));
    }

    private static JSONObject balance(String amount,String type,String date) throws Exception {
        return new JSONObject().put("balance_type",type).put("reference_date",date)
            .put("balance_amount",new JSONObject().put("amount",amount).put("currency","EUR"));
    }

    private static JSONObject tx(boolean debit,String iban,String reference) throws Exception {
        return new JSONObject().put("entry_reference",reference).put("booking_date",debit?"2026-03-27":"2026-03-30")
            .put("status","BOOK").put("credit_debit_indicator",debit?"DBIT":"CRDT")
            .put(debit?"creditor_account":"debtor_account",new JSONObject().put("iban",iban))
            .put("transaction_amount",new JSONObject().put("amount","25.30").put("currency","EUR"));
    }

    private static JSONObject view(JSONObject state,String id) throws Exception {
        JSONArray list=AisLedger.snapshot(state).getJSONArray("accounts");
        for (int i=0;i<list.length();i++) if (id.equals(list.getJSONObject(i).getString("id"))) return list.getJSONObject(i);
        throw new AssertionError("Conto assente");
    }

    private static JSONObject first(JSONObject state,String id) throws Exception {
        return view(state,id).getJSONArray("transactions").getJSONObject(0);
    }

    private static AisRemote source(JSONArray balances,JSONObject... rows) {
        return (path,body,interactive)->{
            check(body==null && path.startsWith("/accounts/"),"Solo letture");
            if (path.endsWith("/balances")) return new JSONObject().put("balances",balances);
            check(path.contains("/transactions?") && path.contains("transaction_status=BOOK"),"Movimenti contabilizzati");
            JSONArray list=new JSONArray();
            for (JSONObject row:rows) list.put(row);
            return new JSONObject().put("transactions",list);
        };
    }

    private static void read(JSONObject state,String id,AisRemote api,long when) throws Exception {
        check(AisFlow.update(api,state,id,when,true),"Lettura prevista");
        check("ok".equals(state.getJSONObject(id).getString("status")) && state.getJSONObject(id).optBoolean("verified"),
            "Dati convalidati");
    }

    static void run() throws Exception {
        JSONObject state=new JSONObject().put("pending",new JSONObject())
            .put("choice",new JSONObject().put("items",new JSONArray().put(account(LEFT,"Riservato"))));
        check(AisLedger.snapshot(state).getJSONArray("accounts").length()==0,"Nessun segnaposto");
        check(!AisFlow.isAccount("bank000000000000000g") && !AisFlow.isAccount("pending"),"Chiavi riservate");
        state.put(A,account(LEFT,"Spese "+LEFT));
        JSONObject waiting=view(state,A);
        check(waiting.isNull("balance") && waiting.getJSONArray("transactions").length()==0
                && "Banca di prova".equals(waiting.getString("bank")) && "account".equals(waiting.getString("kind"))
                && "waiting".equals(waiting.opt("status")),"Prima lettura ancora da fare");
        JSONArray balances=new JSONArray().put(balance("25","CLBD","2026-03-30"))
            .put(balance("50","ITBD","2026-03-29")).put(balance("75","ITBD","2026-03-30").put("credit_debit_indicator","DBIT"));
        JSONObject debit=tx(true,"DE00 0000 0000 0000 0000 02","d"), credit=tx(false,LEFT,"c");
        read(state,A,source(balances,debit),NOW);
        check(view(state,A).getJSONObject("balance").getLong("cents")==-7500,"Saldo aggiornato, tipo e segno");
        check(!first(state,A).has("peer"),"Un solo conto");
        String local=first(state,A).getString("localId");
        state.put(B,account(RIGHT,"Carta 0000 0000 0000 1234").put("kind","card"));
        read(state,B,source(balances,credit),NOW);
        check("matched".equals(first(state,A).opt("transfer")) && B.equals(first(state,A).opt("peer"))
                && A.equals(first(state,B).opt("peer")),"Giroconto in entrambe le direzioni");
        String visible=AisLedger.snapshot(state).toString();
        check(!visible.contains("privato") && !visible.contains("0000 0000") && !visible.contains("DE00")
                && !visible.contains("partyIban") && !visible.contains("uid") && !visible.contains("refHash"),
                "Nessun segreto nella vista");
        JSONObject oneSided=new JSONObject(state.toString());
        oneSided.getJSONObject(B).getJSONArray("transactions").getJSONObject(0).remove("partyIban");
        check(A.equals(first(oneSided,B).opt("peer")),"IBAN su un solo lato");
        JSONObject conflicting=new JSONObject(state.toString());
        conflicting.getJSONObject(B).getJSONArray("transactions").getJSONObject(0).put("partyIban","DE00000000000000000003");
        check(!first(conflicting,A).has("peer") && !first(conflicting,B).has("peer"),"Controparte esterna");
        JSONObject ambiguous=new JSONObject(state.toString());
        read(ambiguous,B,source(balances,credit,tx(false,LEFT,"c2")),NOW+1);
        check(!first(ambiguous,A).has("peer") && !first(ambiguous,B).has("peer"),"Nessuna esclusione ambigua");
        read(state,A,source(balances,debit),NOW+2);
        check(local.equals(first(state,A).getString("localId")),"Categoria correlabile dopo aggiornamento");
        JSONObject a=state.getJSONObject(A);
        AisSchedule.initializeAccount(a,NOW,ZoneOffset.UTC);
        check("2026-03-31".equals(a.getString("dailyFrom")) && !state.getJSONObject(B).has("dailyFrom"),
                "Calendario indipendente");
        AisSchedule.initialize(state,NOW+AisFlow.DAY,ZoneOffset.UTC,false);
        check("2026-03-31".equals(a.getString("dailyFrom")) && "2026-04-01".equals(state.getJSONObject(B).getString("dailyFrom")),
                "Il calendario esistente non si azzera");
        String before=a.getJSONArray("transactions").toString();
        AisFlow.update(source(new JSONArray().put(balance("999","ITAV","2026-03-30"))),state,A,NOW+3,true);
        a=state.getJSONObject(A);
        check("error".equals(a.opt("status")) && "history".equals(a.opt("detail")) &&
                a.getJSONObject("balance").getLong("cents")==-7500 && before.equals(a.getJSONArray("transactions").toString()),
                "Una lettura incompleta non sovrascrive i dati");
        read(state,A,source(balances),NOW+31*AisFlow.DAY);
        check(state.getJSONObject(A).getJSONArray("history").length()==1 && local.equals(first(state,A).getString("localId")),
                "Storico e collegamenti oltre la finestra");
        state.remove(A);
        check(AisLedger.snapshot(state).getJSONArray("accounts").length()==1 && !first(state,B).has("transfer"),
                "Scollegamento di un solo conto");
        state.put("tr",account(LEFT,"Conto TR"));
        read(state,"tr",source(new JSONArray().put(balance("1","ITAV","2026-03-30"))),NOW);
        check(AisLedger.snapshot(state).getJSONArray("accounts").length()==2,"Profilo specializzato senza terna");
        check(AisFlow.update((path,body,interactive)->{
            throw new AssertionError("Nessuna chiamata a consenso scaduto");
        },state,B,NOW+91*AisFlow.DAY,true),"Scadenza locale");
        check("expired".equals(view(state,B).opt("status")) && first(state,B).getLong("cents")==2530,
                "La scadenza conserva il registro");
    }
}
