package it.finmate.core;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsetsController;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

// La copertina non legge il registro e non dipende dal caricamento della WebView.
final class LockCover extends ScrollView {
    private final Activity owner;
    private final FrameLayout root;
    private final SharedPreferences appearance;
    private final TextView brand, message;
    private final Button retry;
    private final ImageView badge;
    private final FrameLayout halo;
    private boolean dark, prompting;

    LockCover(Activity owner,FrameLayout root,OnClickListener onRetry){
        super(owner);
        this.owner=owner;
        this.root=root;
        appearance=owner.getSharedPreferences("appearance",Context.MODE_PRIVATE);
        setFillViewport(true);
        setClickable(true);
        setVerticalScrollBarEnabled(false);
        setOverScrollMode(OVER_SCROLL_IF_CONTENT_SCROLLS);
        LinearLayout body=new LinearLayout(owner);
        body.setGravity(Gravity.CENTER);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(24),dp(26),dp(24),dp(26));
        addView(body,new FrameLayout.LayoutParams(-1,-2));

        halo=new FrameLayout(owner);
        body.addView(halo,dp(132),dp(132));
        ImageView mark=new ImageView(owner);
        mark.setImageResource(drawable("monogram"));
        mark.setPadding(dp(17),dp(17),dp(17),dp(17));
        GradientDrawable fold=new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{0xff077a67,0xff003536});
        fold.setCornerRadius(dp(26));
        mark.setBackground(fold);
        mark.setElevation(dp(4));
        halo.addView(mark,new FrameLayout.LayoutParams(dp(88),dp(88),Gravity.CENTER));
        badge=new ImageView(owner);
        badge.setImageResource(drawable("cover_lock"));
        badge.setPadding(dp(9),dp(9),dp(9),dp(9));
        badge.setElevation(dp(6));
        FrameLayout.LayoutParams position=new FrameLayout.LayoutParams(dp(40),dp(40),Gravity.BOTTOM|Gravity.END);
        position.setMarginEnd(dp(12));
        position.bottomMargin=dp(12);
        halo.addView(badge,position);

        brand=new TextView(owner);
        brand.setText("FinMate");
        brand.setTextSize(34);
        brand.setTypeface(Typeface.create("sans-serif",Typeface.BOLD));
        brand.setLetterSpacing(-0.035f);
        brand.setGravity(Gravity.CENTER);
        brand.setPadding(0,dp(12),0,0);
        body.addView(brand);
        message=new TextView(owner);
        message.setGravity(Gravity.CENTER);
        message.setMaxWidth(dp(332));
        message.setTextSize(16);
        message.setLineSpacing(dp(3),1f);
        message.setPadding(0,dp(10),0,0);
        message.setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_POLITE);
        body.addView(message);
        retry=new Button(owner);
        retry.setAllCaps(false);
        retry.setText(FinLocale.text(owner,"retry"));
        retry.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
        retry.setTextSize(16);
        retry.setMinWidth(dp(220));
        retry.setMinHeight(dp(54));
        retry.setPadding(dp(28),dp(12),dp(28),dp(12));
        retry.setOnClickListener(onRetry);
        retry.setVisibility(GONE);
        LinearLayout.LayoutParams button=new LinearLayout.LayoutParams(-2,-2);
        button.topMargin=dp(28);
        body.addView(retry,button);
        applyTheme(appearance.getString("theme","system"));
        root.addView(this,new FrameLayout.LayoutParams(-1,-1));
    }

    private int dp(int value){return Math.round(value*getResources().getDisplayMetrics().density);}
    private int drawable(String name){
        return getResources().getIdentifier(name,"drawable",owner.getPackageName());
    }

    void appearance(String theme){
        if(!"system".equals(theme) && !"light".equals(theme) && !"dark".equals(theme))return;
        if(theme.equals(appearance.getString("theme","system")))return;
        appearance.edit().putString("theme",theme).apply();
        applyTheme(theme);
    }

    private void applyTheme(String theme){
        dark="dark".equals(theme) || ("system".equals(theme) &&
                (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)==Configuration.UI_MODE_NIGHT_YES);
        int paper=dark?0xff0e161a:0xfff3f6f2;
        int accent=dark?0xff75e3c2:0xff086751, onAccent=dark?0xff101e21:0xffffffff;
        root.setBackgroundColor(paper);
        setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{paper,dark?0xff112520:0xffe6f4ee,paper}));
        GradientDrawable ring=new GradientDrawable();
        ring.setShape(GradientDrawable.OVAL);
        ring.setColor(dark?0xff19362f:0xffd5eee4);
        ring.setStroke(dp(1),dark?0xff25473f:0xffc7e7db);
        halo.setBackground(ring);
        GradientDrawable circle=new GradientDrawable();
        circle.setShape(GradientDrawable.OVAL);
        circle.setColor(dark?0xff15322d:0xffffffff);
        circle.setStroke(dp(2),dark?0xff376057:0xffe4f6ed);
        badge.setBackground(circle);
        badge.setColorFilter(accent);
        brand.setTextColor(dark?0xfff0f7f6:0xff142e29);
        message.setTextColor(dark?0xffb0c4c6:0xff495f59);
        GradientDrawable button=new GradientDrawable();
        button.setColor(accent);
        button.setCornerRadius(dp(18));
        retry.setBackgroundTintList(null);
        retry.setBackground(new RippleDrawable(ColorStateList.valueOf(dark?0x28000000:0x36ffffff),button,null));
        retry.setTextColor(onAccent);
        if(isAttachedToWindow())systemBars();
    }

    @Override protected void onAttachedToWindow(){
        super.onAttachedToWindow();
        systemBars();
    }

    @SuppressWarnings("deprecation")
    private void systemBars(){
        if(Build.VERSION.SDK_INT>=30){
            WindowInsetsController controls=owner.getWindow().getInsetsController();
            int flags=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if(controls!=null)controls.setSystemBarsAppearance(dark?0:flags,flags);
        } else {
            int paper=dark?0xff0e161a:0xfff3f6f2;
            owner.getWindow().setStatusBarColor(paper);
            owner.getWindow().setNavigationBarColor(paper);
            View decor=owner.getWindow().getDecorView();
            int flags=View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            int current=decor.getSystemUiVisibility();
            decor.setSystemUiVisibility(dark?current & ~flags:current | flags);
        }
    }

    // Durante il riconoscimento il foglio di Android occupa la parte bassa dello schermo.
    @Override protected void onSizeChanged(int w,int h,int oldW,int oldH){
        super.onSizeChanged(w,h,oldW,oldH);
        positionCover();
    }

    private void positionCover(){
        int room=prompting?Math.max(0,Math.min(getHeight()/3,getHeight()-dp(310))):0;
        getChildAt(0).setPadding(dp(24),dp(26),dp(24),dp(26)+room);
    }

    void update(boolean accessible,boolean locked,boolean authenticating,String failure){
        prompting=authenticating;
        positionCover();
        setVisibility(accessible?GONE:VISIBLE);
        badge.setVisibility(locked || authenticating?VISIBLE:GONE);
        message.setVisibility(locked || authenticating?VISIBLE:GONE);
        if(locked || authenticating)message.setText(FinLocale.text(owner,failure==null?"lock_message":failure));
        retry.setVisibility(locked && !authenticating?VISIBLE:GONE);
    }
}
