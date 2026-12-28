package it.finmate.core;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.pm.verify.domain.DomainVerificationManager;
import android.content.pm.verify.domain.DomainVerificationUserState;
import android.os.Build;
import android.provider.Settings;
import android.net.Uri;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import java.util.function.Consumer;

// La richiesta parte una sola volta nel browser di sistema. Il link di ritorno resta sul telefono.
final class SandboxConsent {
    static Intent browser(String link) throws AisFlow.AuthError {
        AisFlow.authHost(link);
        return new Intent(Intent.ACTION_VIEW,Uri.parse(link)).addCategory(Intent.CATEGORY_BROWSABLE);
    }

    // I domini riservati .invalid richiedono una scelta esplicita sul dispositivo.
    static String association(Context c) {
        if(Build.VERSION.SDK_INT<31)return "chooser";
        try {
            DomainVerificationUserState state=c.getSystemService(DomainVerificationManager.class)
                    .getDomainVerificationUserState(c.getPackageName());
            if(state!=null && state.isLinkHandlingAllowed()){
                Integer value=state.getHostToStateMap().get(Uri.parse(MobileSync.personal(c)?PersonalAis.HTTPS:AisFlow.HTTPS).getHost());
                if(value!=null && value==DomainVerificationUserState.DOMAIN_STATE_SELECTED)return "selected";
                if(value!=null && value==DomainVerificationUserState.DOMAIN_STATE_VERIFIED)return "verified";
            }
        } catch(Exception ignored) {}
        return "manual";
    }

    static void linkSettings(Activity owner) {
        Uri app=Uri.fromParts("package",owner.getPackageName(),null);
        try {
            if(Build.VERSION.SDK_INT>=31){
                owner.startActivity(new Intent(Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS,app));
                return;
            }
        }catch(android.content.ActivityNotFoundException | SecurityException ignored){}
        owner.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,app));
    }

    static AlertDialog paste(Activity owner,Consumer<Uri> done) {
        EditText field=new EditText(owner);
        field.setId(android.R.id.edit);
        field.setHint(FinLocale.text(owner,"return_link"));
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        field.setSaveEnabled(false);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        field.setImeOptions(EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        AlertDialog dialog=new AlertDialog.Builder(owner).setTitle(FinLocale.text(owner,"return_title"))
                .setView(field).setPositiveButton(FinLocale.text(owner,"verify"),(d,w)->{
                    String url=field.getText().toString().trim();
                    field.setText("");
                    done.accept(Uri.parse(url));
                }).setNegativeButton(FinLocale.text(owner,"cancel"),(d,w)->done.accept(null))
                .setOnCancelListener(d->done.accept(null)).create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.setOnDismissListener(d->field.setText(""));
        dialog.show();
        return dialog;
    }
    private SandboxConsent(){}
}
