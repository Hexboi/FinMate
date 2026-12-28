package it.finmate.core;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.widget.FrameLayout;

import java.util.function.Consumer;

// La preferenza resta sul dispositivo. Nessun esito di autenticazione viene salvato.
final class AppLock {
    static final int CREDENTIAL = 42;
    private static final String ENABLED = "enabled";
    private enum Action { OPEN, ENABLE, DISABLE }

    private final Activity owner;
    private final KeyguardManager keyguard;
    private final SharedPreferences preferences;
    private final Consumer<String> changed;
    private final LockCover cover;
    private boolean enabled, locked, resumed, destroyed;
    private Action action;
    private CancellationSignal signal;
    private String failure;

    AppLock(Activity owner, FrameLayout root, Consumer<String> changed) {
        this.owner = owner;
        this.changed = changed;
        keyguard = owner.getSystemService(KeyguardManager.class);
        preferences = owner.getSharedPreferences("app-lock", Context.MODE_PRIVATE);
        enabled = locked = preferences.getBoolean(ENABLED, false);
        cover = new LockCover(owner, root, v -> {
            if (resumed && locked && action == null) authenticate(Action.OPEN);
        });
    }

    void appearance(String theme) {
        cover.appearance(theme);
    }

    private boolean secure() {
        return keyguard != null && keyguard.isDeviceSecure();
    }

    String status() {
        return enabled ? "on" : secure() ? "off" : "unavailable";
    }

    boolean accessible() {
        return resumed && !destroyed && !locked && action == null;
    }

    private void update(String result) {
        cover.update(accessible(), locked, action != null, failure);
        changed.accept(result);
    }

    void resume() {
        resumed = true;
        boolean persisted = preferences.getBoolean(ENABLED, false);
        if (persisted != enabled) enabled = locked = persisted;
        if (locked && action == null && failure == null) authenticate(Action.OPEN);
        else update(null);
    }

    void pause() {
        resumed = false;
        locked = enabled;
        update(null);
    }

    void destroy() {
        destroyed = true;
        action = null;
        if (signal != null) signal.cancel();
        signal = null;
    }

    void configure(boolean enable) {
        if (!accessible()) return;
        if (enabled == enable) { changed.accept(status()); return; }
        authenticate(enable ? Action.ENABLE : Action.DISABLE);
    }

    @SuppressWarnings("deprecation")
    private void authenticate(Action next) {
        if (!resumed || destroyed || action != null) return;
        action = next;
        failure = null;
        if (!secure()) { finish("unavailable"); return; }
        update(null);
        String title = FinLocale.text(owner, next == Action.OPEN ? "lock_open" :
                next == Action.ENABLE ? "lock_enable" : "lock_disable");
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                signal = new CancellationSignal();
                biometric(title, signal);
            } else {
                Intent intent = keyguard.createConfirmDeviceCredentialIntent(title, null);
                if (intent == null) finish("unavailable");
                else owner.startActivityForResult(intent, CREDENTIAL);
            }
        } catch (RuntimeException e) {
            finish("error");
        }
    }

    @SuppressWarnings("deprecation")
    private void biometric(String title, CancellationSignal attempt) {
        BiometricPrompt.Builder builder = new BiometricPrompt.Builder(owner).setTitle(title);
        if (Build.VERSION.SDK_INT >= 30) {
            builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG
                    | BiometricManager.Authenticators.DEVICE_CREDENTIAL);
        } else {
            builder.setDeviceCredentialAllowed(true);
        }
        builder.build().authenticate(attempt, owner.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
            @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                if (signal == attempt) finish(resumed ? null : "cancelled");
            }

            @Override public void onAuthenticationError(int code, CharSequence text) {
                if (signal != attempt) return;
                boolean cancelled = code == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED
                        || code == BiometricPrompt.BIOMETRIC_ERROR_CANCELED;
                finish(cancelled ? "cancelled" : "error");
            }
        });
    }

    void credentialResult(int code) {
        // Il risultato può precedere onResume. La WebView rimane nascosta fino al rientro.
        if (Build.VERSION.SDK_INT < 29 && action != null)
            finish(code == Activity.RESULT_OK ? null : "cancelled");
    }

    private void finish(String issue) {
        if (destroyed || action == null) return;
        Action completed = action;
        action = null;
        signal = null;
        if (issue == null && !secure()) issue = "unavailable";
        if (issue == null && completed != Action.OPEN) {
            boolean desired = completed == Action.ENABLE;
            if (preferences.edit().putBoolean(ENABLED, desired).commit()) enabled = desired;
            else {
                preferences.edit().putBoolean(ENABLED, enabled).apply();
                issue = "error";
            }
        }
        if (issue == null) locked = false;
        else if (locked) failure = "unavailable".equals(issue) ? "lock_unavailable" : "lock_retry";
        update(completed == Action.OPEN ? null : issue == null ? status() : issue);
    }
}
