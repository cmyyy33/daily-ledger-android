package cn.richang.ledger;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.CancellationSignal;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.Toast;

/** Device-only preferences. No lock settings or credentials are exported with the book. */
final class Privacy {
    static final int CREDENTIAL=841;
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences("privacy",0);}
    static boolean locked(Context c){return prefs(c).getBoolean("lock",false);}
    static boolean masked(Context c){return prefs(c).getBoolean("mask",false);}
    static boolean maskWidgets(Context c){return masked(c)||locked(c);}
    private final Activity activity;
    private final WebView screen;
    private final Button cover;
    private boolean closed,active,waiting,setting,manual;
    private CancellationSignal signal;

    Privacy(Activity a,WebView view){
        activity=a;
        screen=view;
        closed=locked(a);
        FrameLayout frame=new FrameLayout(a);
        frame.addView(view);
        cover=new Button(a);
        cover.setText("日常账本已锁定  ·  点击解锁");
        cover.setOnClickListener(v->authenticate(false));
        frame.addView(cover,new FrameLayout.LayoutParams(-1,-1));
        render();
        a.setContentView(frame);
    }
    private void render(){
        boolean hide=closed||(!active&&locked(activity));
        screen.setVisibility(hide?View.INVISIBLE:View.VISIBLE);
        cover.setVisibility(hide?View.VISIBLE:View.GONE);
        int secure=WindowManager.LayoutParams.FLAG_SECURE;
        if(locked(activity)||masked(activity))activity.getWindow().addFlags(secure);
        else activity.getWindow().clearFlags(secure);
    }
    boolean closed(){return closed;}
    void resume(){
        active=true;
        render();
        if(closed&&!waiting&&!manual)cover.post(()->{if(active&&closed)authenticate(false);});
    }
    void pause(){active=false;render();}
    void stop(){
        if(locked(activity))closed=true;
        manual=false;
        if(!waiting)cancel();
        render();
    }
    void cancel(){
        CancellationSignal old=signal;
        signal=null;
        if(old!=null)old.cancel();
    }
    private void changed(){
        render();
        MonthWidget.refresh(activity);
        QuickWidget.refresh(activity);
        screen.evaluateJavascript("syncPrivacy()",null);
    }
    void mask(boolean enabled){
        if(!active||closed)return;
        prefs(activity).edit().putBoolean("mask",enabled).apply();
        changed();
    }
    private void message(String text){Toast.makeText(activity,text,Toast.LENGTH_SHORT).show();}
    void authenticate(boolean toggle){
        if(!active||signal!=null||waiting||activity.isFinishing()||activity.isDestroyed()||toggle==closed)return;
        setting=toggle;
        if(!activity.getSystemService(KeyguardManager.class).isDeviceSecure()){
            message("请先在系统中设置锁屏密码");return;
        }
        if(Build.VERSION.SDK_INT>=28){
            signal=new CancellationSignal();
            try{Api28.start(this,signal);return;}
            catch(RuntimeException unavailable){cancel();}
        }
        credential();
    }
    @SuppressWarnings("deprecation")
    private void credential(){
        if(!active||waiting)return;
        try{
            Intent intent=activity.getSystemService(KeyguardManager.class)
                .createConfirmDeviceCredentialIntent("日常账本","请验证锁屏密码");
            if(intent!=null){
                waiting=true;
                activity.startActivityForResult(intent,CREDENTIAL);
                return;
            }
        }catch(RuntimeException unavailable){waiting=false;}
        message("无法使用系统验证，请检查锁屏设置");
    }
    void result(int result){
        if(!waiting)return;
        waiting=false;
        if(result==Activity.RESULT_OK)success();
        else manual=true;
    }
    private void success(){
        if(activity.isDestroyed()||activity.isFinishing())return;
        if(setting){
            prefs(activity).edit().putBoolean("lock",!locked(activity)).apply();
            setting=false;
        }
        closed=false;
        changed();
    }

    // Keep framework biometric references out of classes loaded on Android 8.
    private static final class Api28 {
        static void start(Privacy gate,CancellationSignal token){
            Activity a=gate.activity;
            android.hardware.biometrics.BiometricPrompt.Builder builder=
                new android.hardware.biometrics.BiometricPrompt.Builder(a)
                    .setTitle(gate.setting?"更改日常账本应用锁":"解锁日常账本")
                    .setNegativeButton("使用锁屏密码",a.getMainExecutor(),(dialog,which)->{
                        if(gate.signal==token){gate.signal=null;gate.credential();}
                    });
            builder.build().authenticate(token,a.getMainExecutor(),
                new android.hardware.biometrics.BiometricPrompt.AuthenticationCallback(){
                    @Override public void onAuthenticationSucceeded(android.hardware.biometrics.BiometricPrompt.AuthenticationResult result){
                        if(gate.signal==token){gate.signal=null;gate.success();}
                    }
                    @Override public void onAuthenticationError(int code,CharSequence reason){
                        if(gate.signal!=token)return;
                        gate.signal=null;
                        if(code!=5&&code!=10&&code!=13)gate.credential();
                    }
                });
        }
    }
}
