package cn.richang.ledger;

import android.content.Context;
import android.media.AudioAttributes;
import android.os.Vibrator;
import android.os.VibrationEffect;
import android.media.SoundPool;
import android.os.SystemClock;
import java.util.HashMap;
import java.util.HashSet;

/** Short local UI samples, preloaded on the activity's main thread. */
final class UiSounds {
    private final Vibrator vibrator;
    private final AudioAttributes touchUsage = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
    private final SoundPool pool;
    private final HashMap<String,Integer> ids = new HashMap<>();
    private final HashSet<Integer> ready = new HashSet<>();
    private int waiting, variation;
    private long requestedAt;
    private boolean closed;

    UiSounds(Context ctx) {
        vibrator = (Vibrator)ctx.getSystemService(Context.VIBRATOR_SERVICE);
        AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
        pool = new SoundPool.Builder().setMaxStreams(5).setAudioAttributes(attrs).build();
        pool.setOnLoadCompleteListener((p,id,status)->{
            if (closed || status != 0) return;
            ready.add(id);
            if (id == waiting && SystemClock.uptimeMillis()-requestedAt < 150) play(id);
        });
        ids.put("type", pool.load(ctx,R.raw.fx_type,1));
        ids.put("tap", pool.load(ctx,R.raw.fx_tap,1));
        ids.put("choose", pool.load(ctx,R.raw.fx_choose,1));
        ids.put("navigate", pool.load(ctx,R.raw.fx_navigate,1));
        ids.put("back", pool.load(ctx,R.raw.fx_back,1));
        ids.put("erase", pool.load(ctx,R.raw.fx_erase,1));
        ids.put("tick", pool.load(ctx,R.raw.fx_tick,1));
        ids.put("saved", pool.load(ctx,R.raw.fx_saved,1));
        ids.put("alert", pool.load(ctx,R.raw.fx_alert,1));
    }
    void cue(String name) {
        Integer id = ids.get(name);
        if (closed || id == null) return;
        if (vibrator != null && vibrator.hasVibrator()) {
            boolean light = name.equals("type") || name.equals("tick");
            vibrator.vibrate(VibrationEffect.createOneShot(light ? 10 : 19, light ? 65 : 100),touchUsage);
        }
        waiting = 0;
        if (ready.contains(id)) play(id);
        else {waiting = id; requestedAt = SystemClock.uptimeMillis();}
    }
    private void play(int id) {
        float rate = 1f;
        if (id == ids.get("type")) {
            variation=(variation+1)%3;
            rate=.96f+.04f*variation;
        }
        pool.play(id,.85f,.85f,1,0,rate);
    }
    void release() {
        closed = true;
        pool.release();
    }
}
