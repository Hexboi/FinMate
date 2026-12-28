package it.finmate.core;

import android.os.Build;
import android.security.keystore.KeyInfo;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPairGenerator;
import java.security.SecureRandom;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.cert.X509Certificate;
import java.security.interfaces.RSAPublicKey;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Base64;
import java.util.HashSet;
import java.util.Set;

import javax.net.ssl.HttpsURLConnection;

// Solo AIS. Il chiamante verifica l'ambiente con GET /application prima della sessione.
final class AisApi implements AisRemote {
    private static final String ORIGIN = "https://api.enablebanking.com";
    private static final String AGENT = "FinMate/3.0 (Android)";
    private static final String ALIAS = "finmate-ais-v1";
    private static final String UUID = "[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}";
    private static final int REQUEST_LIMIT = 64 * 1024;
    private static final int RESPONSE_LIMIT = 16 * 1024 * 1024;
    private static final int ERROR_LIMIT = 64 * 1024;
    private final String appId;

    static final class Failure extends IOException {
        final int status;
        final String code;
        final long retryAt;

        Failure(int status, String code) {
            this(status, code, 0);
        }

        Failure(int status, String code, long retryAt) {
            super("Richiesta bancaria non riuscita.");
            this.retryAt = retryAt;
            this.status = status;
            this.code = code != null && code.matches("[A-Z][A-Z0-9_]{0,79}") ? code : "HTTP_ERROR";
        }
        boolean limited() {
            return status==429 || "ASPSP_RATE_LIMIT_EXCEEDED".equals(code) || "ACCESS_EXCEEDED".equals(code);
        }

        // La pausa parte dalla ricezione dello stato HTTP, anche se il codice è nel corpo.
        Failure withRetryAfter(String value, long received) {
            long until = Math.max(retryAt, AisApi.retryAt(value, received));
            if (limited())
                until = Math.max(until, received + 6 * AisFlow.HOUR);
            return new Failure(status, code, until);
        }
    }

    // Retry-After può indicare secondi o una data HTTP. Conserviamo solo l'istante.
    static long retryAt(String value, long now) {
        if (value == null || value.length() > 64) return 0;
        String s = value.trim();
        try {
            long at = s.matches("[0-9]+")
                ? Math.addExact(now, Math.multiplyExact(Long.parseLong(s), 1000L))
                : ZonedDateTime.parse(s, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant().toEpochMilli();
            return at > now && at <= 253402300799999L ? at : 0;
        } catch (RuntimeException ignored) {
            return 0;
        }
    }

    AisApi(String appId) throws Exception {
        if (appId == null || !appId.matches(UUID)) throw new Failure(0, "INVALID_APP_ID");
        this.appId = appId;
    }

    private static KeyStore store() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        return store;
    }

    // Solo la preparazione esplicita della chiave pubblica può creare una nuova identità.
    private static synchronized X509Certificate identity() throws Exception {
        KeyStore store = store();
        if (!store.containsAlias(ALIAS)) {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA", "AndroidKeyStore");
            generator.initialize(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN)
                    .setKeySize(4096)
                    .setDigests(KeyProperties.DIGEST_SHA256)
                    .setSignaturePaddings(KeyProperties.SIGNATURE_PADDING_RSA_PKCS1)
                    .build());
            generator.generateKeyPair();
        }
        X509Certificate cert = (X509Certificate) store.getCertificate(ALIAS);
        RSAPublicKey key = (RSAPublicKey) cert.getPublicKey();
        if (key.getModulus().bitLength() != 4096) throw new Failure(0, "INVALID_KEY");
        return cert;
    }

    private static String pem(String type, byte[] encoded) {
        String payload = Base64.getMimeEncoder(64, new byte[]{'\n'}).encodeToString(encoded);
        return "-----BEGIN " + type + "-----\n" + payload + "\n-----END " + type + "-----\n";
    }

    static String publicKeyPem() throws Exception {
        return pem("PUBLIC KEY", identity().getPublicKey().getEncoded());
    }

    static String certificatePem() throws Exception {
        return pem("CERTIFICATE", identity().getEncoded());
    }

    // Prova locale. Nessun input esterno da firmare e nessun token applicativo.
    static JSONObject prepareIdentity() throws Exception {
        X509Certificate cert = identity();
        PrivateKey key = (PrivateKey) store().getKey(ALIAS, null);
        KeyInfo info = KeyFactory.getInstance("RSA", "AndroidKeyStore").getKeySpec(key, KeyInfo.class);
        if (key.getFormat() != null || key.getEncoded() != null || info.getKeySize() != 4096 ||
                info.getOrigin() != KeyProperties.ORIGIN_GENERATED || info.getPurposes() != KeyProperties.PURPOSE_SIGN)
            throw new Failure(0, "INVALID_KEY");

        byte[] challenge = new byte[32];
        new SecureRandom().nextBytes(challenge);
        Signature signer = Signature.getInstance("SHA256withRSA");
        signer.initSign(key);
        signer.update(challenge);
        Signature verifier = Signature.getInstance("SHA256withRSA");
        verifier.initVerify(cert.getPublicKey());
        verifier.update(challenge);
        if (!verifier.verify(signer.sign())) throw new Failure(0, "INVALID_SIGNATURE");

        String level = "unknown";
        if (Build.VERSION.SDK_INT >= 31) {
            switch (info.getSecurityLevel()) {
                case KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT: level = "TEE"; break;
                case KeyProperties.SECURITY_LEVEL_STRONGBOX: level = "StrongBox"; break;
                case KeyProperties.SECURITY_LEVEL_SOFTWARE: level = "software"; break;
            }
        } else if (info.isInsideSecureHardware()) level = "hardware";
        return new JSONObject().put("level", level).put("certificate", pem("CERTIFICATE", cert.getEncoded()));
    }

    private String jwt() throws Exception {
        PrivateKey key = (PrivateKey) store().getKey(ALIAS, null);
        Signature signature = Signature.getInstance("SHA256withRSA");
        signature.initSign(key);
        long now = System.currentTimeMillis() / 1000;
        JSONObject header = new JSONObject().put("typ", "JWT").put("alg", "RS256").put("kid", appId);
        JSONObject claims = new JSONObject().put("iss", "enablebanking.com").put("aud", "api.enablebanking.com")
                .put("iat", now).put("exp", now + 120);
        Base64.Encoder encoder = Base64.getUrlEncoder().withoutPadding();
        String unsigned = encoder.encodeToString(header.toString().getBytes(StandardCharsets.UTF_8)) + "."
                + encoder.encodeToString(claims.toString().getBytes(StandardCharsets.UTF_8));
        signature.update(unsigned.getBytes(StandardCharsets.US_ASCII));
        return unsigned + "." + encoder.encodeToString(signature.sign());
    }

    static boolean allowed(String path, boolean post) {
        if (path == null || path.length() > 16384) return false;
        if (post) return "/auth".equals(path) || "/sessions".equals(path);
        if ("/application".equals(path) || path.matches("/sessions/" + UUID)
                || path.matches("/accounts/" + UUID + "/(?:balances|details)")) return true;
        int split = path.indexOf('?');
        String route = split < 0 ? path : path.substring(0, split);
        boolean banks = "/aspsps".equals(route);
        if (!banks && !route.matches("/accounts/" + UUID + "/transactions")) return false;
        if (split < 0) return true;
        Set<String> seen = new HashSet<>();
        for (String part : path.substring(split + 1).split("&", -1)) {
            int eq = part.indexOf('=');
            if (eq <= 0 || !seen.add(part.substring(0, eq))) return false;
            if (banks) {
                if (!part.matches("country=[A-Z]{2}|psu_type=personal|service=AIS")) return false;
            } else if (!part.matches("date_(from|to)=[0-9]{4}-[0-9]{2}-[0-9]{2}|transaction_status=[A-Z]{4}"
                    + "|strategy=(default|longest)|continuation_key=[a-zA-Z0-9._~+!*'()%=-]+")) return false;
        }
        return true;
    }

    // Non propagare messaggi, dettagli, URL o intestazioni della risposta.
    static JSONObject response(int status, InputStream input) throws Failure {
        boolean ok = status >= 200 && status < 300;
        if (status >= 300 && status < 400) throw new Failure(status, "REDIRECT_REFUSED");
        int limit = ok ? RESPONSE_LIMIT : ERROR_LIMIT;
        String invalid = ok ? "INVALID_RESPONSE" : "HTTP_ERROR";
        if (input == null) throw new Failure(status, invalid);
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[16384];
        for (;;) {
            int n;
            try { n = input.read(chunk); }
            catch (IOException ignored) { throw new Failure(status, "NETWORK_ERROR"); }
            if (n < 0) break;
            if (buffer.size() + n > limit) throw new Failure(status, invalid);
            buffer.write(chunk, 0, n);
        }
        JSONObject json;
        try {
            String text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(buffer.toByteArray())).toString();
            JSONTokener tokens = new JSONTokener(text);
            Object result = tokens.nextValue();
            if (!(result instanceof JSONObject) || tokens.nextClean() != 0 || text.indexOf('\0') >= 0)
                throw new IOException();
            json = (JSONObject) result;
        } catch (Exception ignored) {
            throw new Failure(status, invalid);
        }
        if (!ok) throw new Failure(status, json.optString("error", ""));
        return json;
    }

    @Override public JSONObject call(String path, JSONObject body, boolean interactive) throws Exception {
        boolean post = body != null;
        if (!allowed(path, post)) throw new Failure(0, "INVALID_REQUEST");
        byte[] bytes = post ? body.toString().getBytes(StandardCharsets.UTF_8) : null;
        if (post && bytes.length > REQUEST_LIMIT) throw new Failure(0, "REQUEST_TOO_LARGE");
        String authorization;
        try { authorization = "Bearer " + jwt(); }
        catch (Exception ignored) { throw new Failure(0, "KEY_UNAVAILABLE"); }

        HttpsURLConnection http = null;
        int status = 0;
        long received = 0;
        String retryAfter = null;
        try {
            // TLS e verifica del nome host restano quelli di sistema.
            http = (HttpsURLConnection) new URL(ORIGIN + path).openConnection();
            http.setInstanceFollowRedirects(false);
            http.setUseCaches(false);
            http.setConnectTimeout(15000);
            http.setReadTimeout(30000);
            http.setRequestMethod(post ? "POST" : "GET");
            http.setRequestProperty("Accept", "application/json");
            http.setRequestProperty("User-Agent", AGENT);
            http.setRequestProperty("Authorization", authorization);
            if (interactive && path.startsWith("/accounts/")) http.setRequestProperty("Psu-User-Agent", AGENT);
            if (post) {
                http.setDoOutput(true);
                http.setRequestProperty("Content-Type", "application/json");
                http.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream out = http.getOutputStream()) { out.write(bytes); }
            }
            status = http.getResponseCode();
            if (status >= 300) {
                received = System.currentTimeMillis();
                retryAfter = http.getHeaderField("Retry-After");
            }
            if (status >= 300 && status < 400) throw new Failure(status, "REDIRECT_REFUSED");
            try (InputStream input = status >= 400 ? http.getErrorStream() : http.getInputStream()) {
                return response(status, input);
            }
        } catch (Exception e) {
            Failure failure = e instanceof Failure ? (Failure) e : new Failure(status, "NETWORK_ERROR");
            throw failure.withRetryAfter(retryAfter, received);
        } finally {
            if (http != null) http.disconnect();
        }
    }
}
