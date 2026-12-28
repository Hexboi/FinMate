package it.finmate.core;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.graphics.Insets;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

// Scheda informativa pubblica e locale. Non legge sessioni, chiavi o archivio personale.
public final class NoticeActivity extends Activity {
    static final String PRIVACY="https://finmate.invalid/privacy";
    static final String TERMS="https://finmate.invalid/terms";

    static String documentName(String url) {
        if (PRIVACY.equals(url)) return "privacy.txt";
        if (TERMS.equals(url)) return "terms.txt";
        return null;
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        String url=getIntent().getDataString();
        String path=documentName(url);
        if (!Intent.ACTION_VIEW.equals(getIntent().getAction()) || path==null) { finish();return; }
        String text;
        try (InputStream input=getAssets().open(path); ByteArrayOutputStream bytes=new ByteArrayOutputStream()) {
            byte[] buf=new byte[2048];
            for(int n;(n=input.read(buf))!=-1;)bytes.write(buf,0,n);
            text=new String(bytes.toByteArray(),StandardCharsets.UTF_8);
        } catch(java.io.IOException e) {finish();return;}
        boolean it="it".equals(FinLocale.resolved(this));
        int pad=Math.round(20*getResources().getDisplayMetrics().density);
        ScrollView scroll=new ScrollView(this);
        if(Build.VERSION.SDK_INT>=30){
            scroll.setOnApplyWindowInsetsListener((v,insets)->{
                Insets safe=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
                v.setPadding(safe.left,safe.top,safe.right,safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        LinearLayout page=new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(pad,pad,pad,pad);
        scroll.addView(page);
        TextView heading=new TextView(this);
        heading.setText(text.split("\n",2)[0].trim());
        heading.setTextSize(23);
        heading.setTextColor(Color.rgb(0,80,68));
        page.addView(heading);
        Button copy=new Button(this);
        copy.setAllCaps(false);
        copy.setText((it?"Copia link locale":"Copy local link")+"\n"+url);
        copy.setOnClickListener(v->{
            getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("FinMate",url));
            if(Build.VERSION.SDK_INT<33) Toast.makeText(this,it?"Link copiato":"Link copied",Toast.LENGTH_SHORT).show();
        });
        page.addView(copy);
        TextView content=new TextView(this);
        content.setText(text.substring(text.indexOf('\n')+1).trim());
        content.setTextSize(16);
        content.setTextColor(Color.rgb(21,46,43));
        content.setLineSpacing(0,1.15f);
        content.setTextIsSelectable(true);
        content.setPadding(0,pad/2,0,pad);
        page.addView(content);
        Button close=new Button(this);
        close.setText(it?"Chiudi":"Close");
        close.setOnClickListener(v->finish());
        page.addView(close);
        setContentView(scroll);
    }
}
