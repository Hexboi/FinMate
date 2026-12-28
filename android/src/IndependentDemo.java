package it.finmate.core;

import org.json.JSONArray;
import org.json.JSONObject;
import java.math.BigDecimal;
import java.util.UUID;

// Questa sorgente non effettua richieste HTTP. Usa lo stesso percorso di selezione e lettura dei conti.
final class IndependentDemo implements AisRemote {
    static final String ONE="Banca Aurora · Demo", TWO="Banca Riviera · Demo";
    private final JSONObject state;
    private final long now;
    private String current;

    IndependentDemo(JSONObject state,long now){this.state=state; this.now=now;}

    private JSONObject amount(int cents) throws Exception {
        return new JSONObject().put("currency","EUR").put("amount",BigDecimal.valueOf(cents,2).toPlainString());
    }

    private JSONObject row(String ref,String title,int cents,int days) throws Exception {
        return new JSONObject().put("status","BOOK").put("booking_date",AisFlow.day(state.optLong("demoAnchor",now)-days*AisFlow.DAY))
                .put("entry_reference",ref).put("credit_debit_indicator",cents<0?"DBIT":"CRDT")
                .put("transaction_amount",amount(Math.abs(cents)))
                .put("remittance_information",new JSONArray().put(title));
    }

    @Override public JSONObject call(String path,JSONObject body,boolean interactive) throws Exception {
        if(path.equals("/application"))return new JSONObject().put("environment","PRODUCTION").put("active",true)
                .put("services",new JSONArray().put("AIS")).put("redirect_urls",new JSONArray().put(PersonalAis.HTTPS));
        if(path.equals(PersonalAis.CATALOG)){
            JSONArray banks=new JSONArray();
            for(String name:new String[]{ONE,TWO})banks.put(new JSONObject().put("name",name).put("country","IT")
                    .put("psu_types",new JSONArray().put("personal")).put("maximum_consent_validity",90*86400));
            return new JSONObject().put("aspsps",banks);
        }
        if(path.equals("/auth")){
            current=body.getJSONObject("aspsp").getString("name");
            AisFlow.require(ONE.equals(current)||TWO.equals(current));
            // Il chiamante usa un ritorno sintetico e non apre il browser.
            return new JSONObject().put("url","https://auth.enablebanking.com/simulation");
        }
        if(path.equals("/sessions")){
            AisFlow.require("simulated".equals(body.getString("code")) && current!=null);
            JSONArray list=new JSONArray();
            for(int i:ONE.equals(current)?new int[]{1,2}:new int[]{3}){
                String iban="IT00X000000000000000000000"+i;
                list.put(new JSONObject().put("cash_account_type",i==3?"CARD":"CACC").put("currency","EUR")
                        .put("uid",UUID.randomUUID().toString()).put("identification_hash","example-"+i)
                        .put("account_id",new JSONObject().put("iban",iban)));
            }
            return new JSONObject().put("status","AUTHORIZED").put("psu_type","personal").put("accounts",list)
                    .put("session_id",UUID.randomUUID().toString())
                    .put("aspsp",new JSONObject().put("name",current).put("country","IT"))
                    .put("access",new JSONObject().put("valid_until",AisFlow.iso(now+89*AisFlow.DAY)));
        }
        for(String id:AisFlow.accountIds(state)){
            JSONObject a=state.getJSONObject(id);
            if(a.isNull("uid") || !path.startsWith("/accounts/"+a.getString("uid")+"/"))continue;
            String h=a.getString("hash");
            AisFlow.require(h.matches("example-[123]"));
            int i=h.charAt(h.length()-1)-'0';
            if(path.endsWith("/balances"))return new JSONObject().put("balances",new JSONArray().put(
                    new JSONObject().put("balance_type","ITAV").put("reference_date",AisFlow.day(now))
                            .put("balance_amount",amount(i==1?125040:i==2?80000:21510))));
            if(path.contains("/transactions?")){
                JSONArray rows=new JSONArray();
                if(i==1)rows.put(row("market","Supermercato Aurora",-3760,0)).put(row("income","Stipendio",150000,2));
                else if(i==2)rows.put(row("interest","Interessi sul risparmio",470,1));
                else rows.put(row("book","Libreria Riviera",-1490,0)).put(row("bus","Trasporti urbani",-200,1));
                return new JSONObject().put("transactions",rows);
            }
        }
        throw new java.io.IOException();
    }
}
