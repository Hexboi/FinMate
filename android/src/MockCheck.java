package it.finmate.core;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Instant;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

// Verifica in memoria la terna di tests/mock-aspsp.mjs. Solo gli esiti escono dalla classe.
final class MockCheck {
    private static final int[] BALANCES = {101000, 9000, 10000};
    private static final int[] COUNTS = {11, 1, 1};

    private static String identifier(JSONObject item, String key) throws Exception {
        Object value = item.opt(key);
        AisFlow.require(value instanceof String && !((String)value).trim().isEmpty());
        return (String)value;
    }

    private static long cents(JSONObject item) throws Exception {
        AisFlow.require("EUR".equals(item.opt("currency")) && item.opt("cents") instanceof Number);
        long value = item.getLong("cents");
        AisFlow.require(value == item.getDouble("cents"));
        return value;
    }

    private static Map<String,List<Object>> rows(JSONObject state) throws Exception {
        JSONArray accounts = AisLedger.snapshot(state).getJSONArray("accounts");
        AisFlow.require(accounts.length() == 3);
        Map<String,List<Object>> result = new HashMap<>();
        for (int i = 0; i < accounts.length(); i++) {
            JSONObject account = accounts.getJSONObject(i);
            String id = AisFlow.IDS[i];
            JSONArray entries = account.getJSONArray("transactions");
            AisFlow.require(id.equals(account.opt("id")) && entries.length() == COUNTS[i]
                    && cents(account.getJSONObject("balance")) == BALANCES[i]);
            int sides = 0;
            for (int j = 0; j < entries.length(); j++) {
                JSONObject row = entries.getJSONObject(j);
                long amount = cents(row);
                Object peer = row.opt("peer");
                if (row.has("transfer") || peer != null) {
                    AisFlow.require("matched".equals(row.opt("transfer"))
                            && (i == 0 && amount == -10000 && "tr".equals(peer)
                             || i == 2 && amount == 10000 && "bcc".equals(peer)));
                    sides++;
                }
                List<Object> fields = Arrays.asList(id, amount, row.opt("date"), row.opt("dateKind"),
                        row.opt("title"), peer);
                AisFlow.require(result.put(identifier(row, "localId"), fields) == null);
            }
            AisFlow.require(sides == (i == 1 ? 0 : 1));
        }
        AisFlow.require(result.size() == 13);
        return result;
    }

    static boolean same(JSONObject before, JSONObject after) {
        try {
            Set<String> hashes = new HashSet<>();
            for (String id : AisFlow.IDS) {
                String hash = identifier(before.getJSONObject(id), "hash");
                if (!hashes.add(hash) || !hash.equals(after.getJSONObject(id).opt("hash"))) return false;
            }
            return rows(before).equals(rows(after));
        } catch (Exception ignored) { return false; }
    }

    static boolean renewed(JSONObject before, JSONObject after) {
        try {
            Set<String> uids = new HashSet<>();
            for (String id : AisFlow.IDS) {
                JSONObject old = before.getJSONObject(id), next = after.getJSONObject(id);
                if (!"ok".equals(next.opt("status"))
                        || !uids.add(identifier(old, "uid").toLowerCase(Locale.ROOT))
                        || !uids.add(identifier(next, "uid").toLowerCase(Locale.ROOT))) return false;
                for (String key : new String[]{"validUntil", "updatedAt"}) {
                    if (!Instant.parse(next.getString(key)).isAfter(Instant.parse(old.getString(key)))) return false;
                }
            }
            return same(before, after);
        } catch (Exception ignored) { return false; }
    }

    private MockCheck() {}
}
