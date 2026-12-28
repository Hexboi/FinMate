package it.finmate.core;

import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

final class Backup {
    static final int MAX_DATA_BYTES = 36 * 1024 * 1024;
    static final int MIN_PASSWORD_LENGTH = 12;

    // v1: MAPP | versione | sale (16) | nonce (12) | dati cifrati | tag (16).
    // Tutta l'intestazione è autenticata. I parametri PBKDF2 sono fissi per versione.
    private static final byte[] PREFIX = {'M', 'A', 'P', 'P', 1};
    private static final int ITERATIONS = 600_000;
    private static final int NONCE_OFFSET = PREFIX.length + 16;
    private static final int NONCE_BYTES = 12;
    private static final int HEADER_BYTES = NONCE_OFFSET + NONCE_BYTES;
    private static final int TAG_BYTES = 16;
    static final int MAX_FILE_BYTES = MAX_DATA_BYTES + HEADER_BYTES + TAG_BYTES;
    private static final SecureRandom RANDOM = new SecureRandom();

    private Backup() {}

    // La password originale resta al chiamante, che la cancella dopo l'uso.
    private static Cipher cipher(int mode, byte[] header, char[] password) throws GeneralSecurityException {
        if (password == null || Character.codePointCount(password, 0, password.length) < MIN_PASSWORD_LENGTH)
            throw new IllegalArgumentException("La password richiede almeno 12 caratteri.");
        byte[] salt = Arrays.copyOfRange(header, PREFIX.length, NONCE_OFFSET);
        PBEKeySpec spec = new PBEKeySpec(password, salt, ITERATIONS, 256);
        byte[] key = null;
        try {
            key = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(mode, new SecretKeySpec(key, "AES"),
                    new GCMParameterSpec(TAG_BYTES * 8, header, NONCE_OFFSET, NONCE_BYTES));
            cipher.updateAAD(header, 0, HEADER_BYTES);
            return cipher;
        } finally {
            spec.clearPassword();
            if (key != null) Arrays.fill(key, (byte) 0);
        }
    }

    static byte[] encrypt(byte[] data, char[] password) throws Exception {
        if (data == null || data.length > MAX_DATA_BYTES)
            throw new IllegalArgumentException("Dimensione dei dati non valida.");
        byte[] header = new byte[HEADER_BYTES];
        RANDOM.nextBytes(header);
        System.arraycopy(PREFIX, 0, header, 0, PREFIX.length);
        Cipher aes = cipher(Cipher.ENCRYPT_MODE, header, password);
        byte[] file = Arrays.copyOf(header, HEADER_BYTES + data.length + TAG_BYTES);
        int written = aes.doFinal(data, 0, data.length, file, HEADER_BYTES);
        if (written != file.length - HEADER_BYTES) throw new GeneralSecurityException();
        return file;
    }

    static byte[] decrypt(byte[] data, char[] password) throws Exception {
        if (data == null || data.length < HEADER_BYTES + TAG_BYTES || data.length > MAX_FILE_BYTES)
            throw new GeneralSecurityException("Dimensione del backup non valida.");
        for (int i = 0; i < PREFIX.length; i++) {
            if (data[i] != PREFIX[i]) throw new GeneralSecurityException("Formato del backup non supportato.");
        }
        Cipher aes = cipher(Cipher.DECRYPT_MODE, data, password);
        return aes.doFinal(data, HEADER_BYTES, data.length - HEADER_BYTES);
    }
}
