package it.finmate.core;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import java.io.ByteArrayInputStream;
import java.io.Closeable;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.spec.ECGenParameterSpec;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLServerSocket;
import javax.net.ssl.SSLSocket;
import javax.security.auth.x500.X500Principal;

final class WifiSync {
    interface Listener {
        String request();
        void received(String result);
    }

    // Una nuova Activity attende la chiusura del listener precedente solo sul worker.
    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor();
    private static final String ALIAS = "finmate-wifi-v1";
    private static final int PORT = 41453;
    private static final String HASH = "[0-9a-f]{64}";
    private final Context app;
    private final byte[] secret;
    private final Listener callback;
    private volatile Session active;

    WifiSync(Context app, String token, Listener callback) {
        if (token == null || !token.matches(HASH)) throw new IllegalArgumentException();
        this.app = app.getApplicationContext();
        this.secret = token.getBytes(StandardCharsets.US_ASCII);
        this.callback = callback;
    }

    private static synchronized KeyStore identity() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (!store.containsAlias(ALIAS)) {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("EC", "AndroidKeyStore");
            generator.initialize(new KeyGenParameterSpec.Builder(ALIAS,
                    KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY)
                    .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_NONE, KeyProperties.DIGEST_SHA256,
                            KeyProperties.DIGEST_SHA384, KeyProperties.DIGEST_SHA512)
                    .setCertificateSubject(new X500Principal("CN=FinMate")).build());
            generator.generateKeyPair();
        }
        return store;
    }

    static String fingerprint() throws Exception {
        return digest(identity().getCertificate(ALIAS).getEncoded());
    }

    private static SSLServerSocket newServer() throws Exception {
        KeyManagerFactory keys = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        keys.init(identity(), null);
        SSLContext tls = SSLContext.getInstance("TLS");
        tls.init(keys.getKeyManagers(), null, null);
        SSLServerSocket server = (SSLServerSocket) tls.getServerSocketFactory().createServerSocket();
        boolean modern = Arrays.asList(server.getSupportedProtocols()).contains("TLSv1.3");
        server.setEnabledProtocols(modern ? new String[]{"TLSv1.3", "TLSv1.2"} : new String[]{"TLSv1.2"});
        return server;
    }

    private static final class Endpoint {
        final Network network;
        final Inet4Address ip;

        Endpoint(Network network, Inet4Address ip) {
            this.network = network;
            this.ip = ip;
        }
    }

    private static Endpoint wifi(Context context) {
        try {
            ConnectivityManager cm = context.getSystemService(ConnectivityManager.class);
            Network net = cm == null ? null : cm.getActiveNetwork();
            if (net == null) return null;
            NetworkCapabilities caps = cm.getNetworkCapabilities(net);
            if (caps == null || !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                    || caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
                    || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return null;
            LinkProperties props = cm.getLinkProperties(net);
            if (props == null) return null;
            for (LinkAddress link : props.getLinkAddresses()) {
                if (link.getAddress() instanceof Inet4Address && link.getAddress().isSiteLocalAddress())
                    return new Endpoint(net, (Inet4Address) link.getAddress());
            }
        } catch (SecurityException ignored) {}
        return null;
    }

    static String address(Context c) {
        Endpoint endpoint = wifi(c);
        return endpoint == null ? null : endpoint.ip.getHostAddress();
    }

    synchronized void start(String expectedAddress) {
        if (active != null) return;
        active = new Session(expectedAddress);
        WORKER.execute(active);
    }

    synchronized void stop() {
        Session previous = active;
        active = null;
        if (previous != null) {
            // onPause invalida subito la sessione. Chiusura TLS fuori dal thread UI.
            try { previous.timer.execute(previous::disconnect); }
            catch (RejectedExecutionException ignored) {} // Worker già terminato.
        }
    }

    private static void close(Closeable socket) {
        if (socket != null) try { socket.close(); } catch (IOException ignored) {}
    }

    // Una sessione resta vincolata alla rete e all'indirizzo di apertura.
    private final class Session implements Runnable {
        final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
        final String expectedAddress;
        Endpoint initial;
        volatile SSLServerSocket listener;
        volatile SSLSocket client;
        volatile long deadline;

        Session(String expectedAddress) {
            this.expectedAddress = expectedAddress;
        }

        boolean online() {
            if (active != this || initial == null) return false;
            Endpoint now = wifi(app);
            return active == this && now != null && initial.network.equals(now.network) && initial.ip.equals(now.ip);
        }

        void disconnect() {
            close(listener);
            close(client);
        }

        @Override public void run() {
            try {
                if (active != this) return;
                initial = wifi(app);
                if (initial == null || !initial.ip.getHostAddress().equals(expectedAddress)) return;
                try (SSLServerSocket server = newServer()) {
                    server.setReuseAddress(true);
                    listener = server;
                    if (!online()) return;
                    server.bind(new InetSocketAddress(initial.ip, PORT), 1);
                    // Un limite assoluto copre anche letture lente con traffico intermittente.
                    timer.scheduleWithFixedDelay(() -> {
                        if (!online()) disconnect();
                        SSLSocket socket = client;
                        if (socket != null && System.nanoTime() >= deadline) close(socket);
                    }, 1, 1, TimeUnit.SECONDS);
                    while (online() && !server.isClosed()) {
                        SSLSocket accepted = (SSLSocket) server.accept();
                        try (SSLSocket socket = accepted) {
                            deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
                            client = socket;
                            if (!online() || !initial.ip.equals(socket.getLocalAddress())
                                    || !(socket.getInetAddress() instanceof Inet4Address)
                                    || !socket.getInetAddress().isSiteLocalAddress()) continue;
                            socket.setSoTimeout(5000);
                            socket.startHandshake();
                            DataInputStream in = new DataInputStream(socket.getInputStream());
                            if (!authorized(in, secret) || !online()) continue;
                            deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(100);
                            String request = callback.request();
                            if (request == null || !request.matches("pull|refresh [0-9a-f]{32}")) continue;
                            socket.setSoTimeout(request.equals("pull") ? 15000 : 70000);
                            send(socket.getOutputStream(), request);
                            String header = line(in, 88);
                            socket.setSoTimeout(15000);
                            Frame frame = new Frame(header, in);
                            String reply = SyncProvider.IO.submit(() -> {
                                if (socket.isClosed() || !online()) throw new IOException();
                                return frame.commit(app);
                            }).get(15, TimeUnit.SECONDS);
                            if (!online() || socket.isClosed()) continue;
                            send(socket.getOutputStream(), reply);
                            if (active == this && frame.hash.equals(reply)) callback.received(frame.result);
                        } catch (Exception ignored) {
                            // Le connessioni non autenticate o incomplete si chiudono senza risposta.
                        } finally {
                            client = null;
                        }
                    }
                }
            } catch (Exception ignored) {
                // Il chiamante riceve solo lo stato, mai dati di rete o credenziali.
            } finally {
                timer.shutdownNow();
                boolean report;
                synchronized (WifiSync.this) {
                    report = active == this;
                    if (report) active = null;
                }
                if (report) callback.received("offline");
            }
        }
    }

    private static final class Frame {
        final String result;
        final String hash;
        final byte[] data;

        Frame(String header, DataInputStream in) throws Exception {
            String[] fields = header.split(" ", -1);
            if (fields.length != 3 || !fields[0].matches("ok|error|limited|expired|partial|nochange|pending")
                    || !fields[1].matches("0|[1-9][0-9]{0,7}")) throw new IOException();
            result = fields[0];
            hash = fields[2];
            int length = Integer.parseInt(fields[1]);
            if (length > Snapshot.LIMIT || !(hash.matches(HASH) || (length == 0 && hash.equals("-"))))
                throw new IOException();
            data = length == 0 ? null : new byte[length];
            if (data != null) {
                in.readFully(data);
                if (!hash.equals(digest(data))) throw new IOException();
            }
        }

        String commit(Context context) throws Exception {
            if (hash.equals("-")) return "-";
            if (data != null) Snapshot.save(context, new ByteArrayInputStream(data));
            byte[] saved = Snapshot.load(context);
            if (saved == null || !hash.equals(digest(saved))) return "-";
            if (data != null) context.getContentResolver().notifyChange(SyncProvider.STATUS, null, 0);
            return hash;
        }
    }

    private static boolean authorized(DataInputStream in, byte[] secret) throws IOException {
        byte[] token = new byte[64];
        try {
            in.readFully(token);
            return in.read() == '\n' && MessageDigest.isEqual(secret, token);
        } finally {
            Arrays.fill(token, (byte) 0);
        }
    }

    private static String line(DataInputStream in, int limit) throws IOException {
        StringBuilder text = new StringBuilder();
        for (;;) {
            int b = in.read();
            if (b == '\n') return text.toString();
            if (b < 32 || b > 126 || text.length() >= limit) throw new IOException();
            text.append((char) b);
        }
    }

    private static void send(OutputStream out, String text) throws IOException {
        out.write((text + "\n").getBytes(StandardCharsets.US_ASCII));
        out.flush();
    }

    private static String digest(byte[] data) throws Exception {
        String hex = "0123456789abcdef";
        StringBuilder result = new StringBuilder(64);
        for (byte b : MessageDigest.getInstance("SHA-256").digest(data))
            result.append(hex.charAt((b & 255) >>> 4)).append(hex.charAt(b & 15));
        return result.toString();
    }
}
