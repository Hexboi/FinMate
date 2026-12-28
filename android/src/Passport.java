package it.finmate.core;

import android.content.Context;
import android.os.SystemClock;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;

import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

// Un solo tentativo via USB. La prova contiene il digest della copia locale e
// l'identità già abbinata via Wi-Fi, senza usare la rete né inviare il segreto.
final class Passport {
    private static final int IV = 12, TAG = 16;
    private static final long TTL = 60_000;
    private final long started = SystemClock.elapsedRealtime();
    private final String nonce;
    String step="INPUT";

    Passport() {
        byte[] random = new byte[32];
        new SecureRandom().nextBytes(random);
        nonce = SyncProvider.hex(random);
    }

    private static Mac pairing(Context c) throws Exception {
        byte[] pair = Snapshot.load(c, "pairing");
        if (pair == null) throw new IOException();
        String token = new JSONObject(new String(pair, StandardCharsets.UTF_8)).getString("token");
        if (!token.matches("[0-9a-f]{64}")) throw new IOException();
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(token.getBytes(StandardCharsets.US_ASCII), "HmacSHA256"));
        return mac;
    }

    private String context(Context c) throws Exception {
        byte[] data = Snapshot.load(c);
        if (data == null || SystemClock.elapsedRealtime() - started > TTL) throw new IOException();
        return "finmate-ledger-v1 " + nonce + " " + SyncProvider.sha(data) + " " + WifiSync.fingerprint();
    }

    private static byte[] mac(Mac key, String text) {
        return key.doFinal(text.getBytes(StandardCharsets.US_ASCII));
    }

    String challenge(Context c) throws Exception {
        return nonce + "." + SyncProvider.hex(mac(pairing(c), "hello " + context(c)));
    }

    // Chiamato una volta sola sulla stessa coda che riceve le copie USB e Wi-Fi.
    String receive(Context c, InputStream input) throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        InputStream decoded=java.util.Base64.getDecoder().wrap(input);
        for (int n; (n = decoded.read(buf)) != -1;) {
            if (bytes.size() + n > Snapshot.LIMIT + IV + TAG) throw new IOException();
            bytes.write(buf, 0, n);
        }
        byte[] wire = bytes.toByteArray();
        if (input.read()!=-1 || wire.length <= IV + TAG) throw new IOException();
        step="PAIRING";
        Mac pairing = pairing(c);
        String context = context(c);
        step="ENVELOPE";
        Cipher aes = Cipher.getInstance("AES/GCM/NoPadding");
        aes.init(Cipher.DECRYPT_MODE, new SecretKeySpec(mac(pairing, "key " + context), "AES"),
                new GCMParameterSpec(TAG * 8, wire, 0, IV));
        aes.updateAAD(context.getBytes(StandardCharsets.US_ASCII));
        step="DECODE";
        byte[] clear = aes.doFinal(wire, IV, wire.length - IV);
        step="FORMAT";
        JSONObject bundle = new JSONObject(new String(clear, StandardCharsets.UTF_8));
        // Le scritture PC sono serializzate fino al confronto e al salvataggio.
        step="STAGE";
        MobileSync.IO.submit(() -> {
            MobileSync.stage(c, bundle);
            return null;
        }).get();
        return SyncProvider.hex(mac(pairing, "ready " + context + " " + SyncProvider.sha(clear)));
    }
}
