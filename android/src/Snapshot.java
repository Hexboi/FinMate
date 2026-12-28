package it.finmate.core;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import android.util.JsonReader;
import android.util.JsonToken;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class Snapshot {
    static final int LIMIT = 16 * 1024 * 1024;
    private static final int NONCE = 12;

    private static AtomicFile file(Context context, String name) {
        return new AtomicFile(new File(context.getNoBackupFilesDir(), name + ".gcm"));
    }

    private static SecretKey key(boolean create, String name) throws Exception {
        String alias = "finmate-" + name + "-v1";
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        SecretKey existing = (SecretKey) store.getKey(alias, null);
        if (existing != null || !create) return existing;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(alias,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build());
        return generator.generateKey();
    }

    private static byte[] readObject(InputStream input) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[16384];
        for (int n; (n = input.read(chunk)) != -1;) {
            if (buffer.size() + n > LIMIT) throw new IOException();
            buffer.write(chunk, 0, n);
        }
        byte[] bytes = buffer.toByteArray();
        // Strict UTF-8 decoding and a single top-level object. Do not reserialize:
        // the acknowledgement covers exactly the original bytes sent by the PC.
        try (JsonReader json = new JsonReader(new InputStreamReader(
                new ByteArrayInputStream(bytes), StandardCharsets.UTF_8.newDecoder()))) {
            json.setLenient(false);
            if (json.peek() != JsonToken.BEGIN_OBJECT) throw new IOException();
            json.skipValue();
            if (json.peek() != JsonToken.END_DOCUMENT) throw new IOException();
        }
        return bytes;
    }

    static void save(Context context, InputStream input) throws Exception {
        save(context, input, false);
    }

    static void save(Context context, InputStream input, boolean manual) throws Exception {
        save(context, input, manual ? "manual" : "snapshot");
    }

    static synchronized void save(Context context, InputStream input, String name) throws Exception {
        byte[] data = readObject(input);
        Cipher aes = Cipher.getInstance("AES/GCM/NoPadding");
        aes.init(Cipher.ENCRYPT_MODE, key(true, name));
        byte[] iv = aes.getIV();
        if (iv.length != NONCE) throw new IOException();
        byte[] ciphertext = aes.doFinal(data);
        AtomicFile target = file(context, name);
        FileOutputStream out = target.startWrite();
        try {
            out.write(iv);
            out.write(ciphertext);
            target.finishWrite(out);
        } catch (Exception e) {
            target.failWrite(out);
            throw e;
        }
    }

    static byte[] load(Context context) throws Exception {
        return load(context, false);
    }

    static byte[] load(Context context, boolean manual) throws Exception {
        return load(context, manual ? "manual" : "snapshot");
    }

    static synchronized byte[] load(Context context, String name) throws Exception {
        AtomicFile source = file(context, name);
        byte[] bytes;
        try {
            bytes = source.readFully();
        } catch (FileNotFoundException e) {
            if (!source.getBaseFile().exists()) return null;
            throw e;
        }
        if (bytes.length < NONCE + 16 || bytes.length > LIMIT + NONCE + 16) throw new IOException();
        Cipher aes = Cipher.getInstance("AES/GCM/NoPadding");
        aes.init(Cipher.DECRYPT_MODE, key(false, name), new GCMParameterSpec(128, bytes, 0, NONCE));
        return aes.doFinal(bytes, NONCE, bytes.length - NONCE);
    }

    private Snapshot() {}
}
