package it.finmate.core;

import org.json.JSONArray;
import org.json.JSONObject;

import java.math.BigDecimal;

// Istituti fittizi della prova locale. Nessuna chiamata a servizi esterni.
final class DemoBank implements AisRemote {
    private static final String IBAN="IT00X0000000000000000000000";
    private static final String COFFEE="Caffè in piazza";
    private static final long TERM=89*AisFlow.DAY;
    private static final long OPEN=187240, PRICE=120;

    private final String id;
    private final long now;
    private final JSONObject account;

    DemoBank(String id,long now,JSONObject state) {
        this.id=id;
        this.now=now;
        account=state.optJSONObject(id);
    }

    static void seed(JSONObject state,long now) throws Exception {
        int n=0;
        for (String id:AisFlow.IDS) {
            JSONObject item=new JSONObject().put("uid","00000000-0000-4000-8000-00000000000"+(++n))
                .put("hash","demo-"+id).put("validUntil",AisFlow.iso(now+TERM))
                .put("status","waiting").put("nextAt",AisFlow.iso(now));
            if ("tr".equals(id)) item.put("iban",IBAN);
            state.put(id,item);
        }
    }

    private static JSONObject money(long cents) throws Exception {
        return new JSONObject().put("currency","EUR").put("amount",BigDecimal.valueOf(cents,2).toPlainString());
    }

    private static JSONObject row(String ref,String day,String title,long cents) throws Exception {
        return new JSONObject().put("entry_reference",ref).put("status","BOOK").put("booking_date",day)
            .put("transaction_date",day).put("credit_debit_indicator",cents<0 ? "DBIT" : "CRDT")
            .put("transaction_amount",money(Math.abs(cents))).put("remittance_information",new JSONArray().put(title));
    }

    private JSONObject balances(long coffees) throws Exception {
        boolean bcc="bcc".equals(id), tr="tr".equals(id);
        JSONObject balance=new JSONObject().put("balance_type",bcc ? "ITAV" : tr ? "OTHR" : "FWAV")
            .put("balance_amount",money(bcc ? OPEN-coffees*PRICE : tr ? 235000 : 8620))
            .put("reference_date",AisFlow.day(now));
        if (tr) balance.put("name","AVAILABLE");
        return new JSONObject().put("balances",new JSONArray().put(balance));
    }

    private JSONObject transactions(boolean second,long coffees) throws Exception {
        long start=AisFlow.time(account.getString("validUntil"))-TERM;
        String today=AisFlow.day(start), yesterday=AisFlow.day(start-AisFlow.DAY), before=AisFlow.day(start-2*AisFlow.DAY);
        JSONArray rows=new JSONArray();
        JSONObject first, overlap, last;
        if ("bcc".equals(id)) {
            // Le spese già registrate mantengono data e riferimento anche dopo il riavvio.
            if (!second && coffees>0) {
                rows.put(row("bar-"+coffees,AisFlow.day(now),COFFEE,-PRICE));
                JSONArray prior=account.getJSONArray("transactions");
                for (int i=0; i<prior.length(); i++) {
                    JSONObject t=prior.getJSONObject(i);
                    if (COFFEE.equals(t.opt("title"))) rows.put(row("bar-"+(--coffees),t.getString("date"),COFFEE,-PRICE));
                }
            }
            first=row("spesa",today,"Supermercato del Porto",-4760);
            overlap=row("versamento",yesterday,"Bonifico a Trade Republic",-25000)
                .put("creditor_account",new JSONObject().put("iban",IBAN));
            last=row("stipendio",before,"Stipendio",185000);
        } else if ("tasca".equals(id)) {
            first=row("farmacia",today,"Farmacia Centrale",-990);
            overlap=row("bus",yesterday,"Start Romagna",-350);
            last=row("pane",before,"Panetteria del Corso",-640);
        } else {
            first=row("libri",today,"Libreria del Centro",-1290);
            overlap=row("accredito",yesterday,"Bonifico da BCC",25000);
            last=row("interessi",before,"Interessi attivi",350);
        }
        // L'ultima operazione della prima pagina apre anche la seconda.
        JSONObject page=new JSONObject().put("transactions",rows);
        if (second) rows.put(overlap).put(last);
        else {
            rows.put(first).put(overlap);
            page.put("continuation_key","seconda");
        }
        return page;
    }

    @Override public JSONObject call(String path,JSONObject body,boolean interactive) throws Exception {
        AisFlow.account(id);
        AisFlow.require(body==null && account!=null && ("demo-"+id).equals(account.opt("hash")));
        String base="/accounts/"+account.getString("uid");
        JSONObject previous=account.optJSONObject("balance");
        long coffees="bcc".equals(id) && previous!=null ? (OPEN-previous.getLong("cents"))/PRICE+1 : 0;
        if (path.equals(base+"/balances")) return balances(coffees);
        String query=base+"/transactions?date_from="+AisFlow.day(now-29*AisFlow.DAY)+
            "&date_to="+AisFlow.day(now)+"&transaction_status=BOOK";
        boolean second=path.equals(query+"&continuation_key=seconda");
        AisFlow.require(second || path.equals(query));
        return transactions(second,coffees);
    }
}
