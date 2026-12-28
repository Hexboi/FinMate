package it.finmate.core;

import android.app.LocaleManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.os.Build;
import android.os.LocaleList;

import java.util.Locale;

// La selezione Android riguarda il dispositivo, non l'archivio trasferibile.
final class FinLocale {
    private static final String SYSTEM="system", LANGUAGE="language";
    private FinLocale(){}

    private static SharedPreferences settings(Context c){
        return c.getSharedPreferences("appearance",Context.MODE_PRIVATE);
    }

    private static boolean supported(String code){
        return "it".equals(code) || "en".equals(code) || "fr".equals(code) || "es".equals(code);
    }

    private static String first(LocaleList list,String fallback){
        for(int i=0;i<list.size();i++){
            String code=list.get(i).getLanguage();
            if(supported(code))return code;
        }
        return fallback;
    }

    static String language(Context c){
        if(Build.VERSION.SDK_INT>=33)
            return first(c.getSystemService(LocaleManager.class).getApplicationLocales(),SYSTEM);
        String code=settings(c).getString(LANGUAGE,SYSTEM);
        return supported(code)?code:SYSTEM;
    }

    static String resolve(String choice,LocaleList system){
        return supported(choice)?choice:first(system,"en");
    }

    static String resolved(Context c){
        LocaleList system=Build.VERSION.SDK_INT>=33 ? c.getSystemService(LocaleManager.class).getSystemLocales()
                : Resources.getSystem().getConfiguration().getLocales();
        return resolve(language(c),system);
    }

    static void set(Context c,String code){
        if(!SYSTEM.equals(code) && !supported(code))return;
        if(Build.VERSION.SDK_INT>=33){
            LocaleManager manager=c.getSystemService(LocaleManager.class);
            LocaleList locales=SYSTEM.equals(code)?LocaleList.getEmptyLocaleList():LocaleList.forLanguageTags(code);
            if(!locales.equals(manager.getApplicationLocales()))manager.setApplicationLocales(locales);
        } else settings(c).edit().putString(LANGUAGE,code).apply();
    }

    // Al primo avvio dopo l'aggiornamento ad Android 13 conserva una scelta fatta su Android 12.
    static void migrate(Context c){
        if(Build.VERSION.SDK_INT<33 || !settings(c).contains(LANGUAGE))return;
        if(SYSTEM.equals(language(c)))set(c,settings(c).getString(LANGUAGE,SYSTEM));
        settings(c).edit().remove(LANGUAGE).apply();
    }

    static String payload(Context c){
        return "{language:'"+language(c)+"',resolved:'"+resolved(c)+"'}";
    }

    static String text(Context c,String name,Object... args){
        Configuration config=new Configuration(c.getResources().getConfiguration());
        config.setLocales(new LocaleList(Locale.forLanguageTag(resolved(c))));
        Resources resources=c.createConfigurationContext(config).getResources();
        int id=resources.getIdentifier(name,"string",c.getPackageName());
        return args.length==0?resources.getString(id):resources.getString(id,args);
    }
}
