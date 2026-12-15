package cn.richang.ledger;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.widget.RemoteViews;
import android.widget.Toast;
import java.math.BigDecimal;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class QuickWidget extends AppWidgetProvider {
    static final String MANAGE="cn.richang.ledger.MANAGE_TEMPLATES";
    private static final String RECORD="cn.richang.ledger.QUICK_RECORD";
    private static final String UNDO="cn.richang.ledger.QUICK_UNDO";
    private static final int FLAGS=PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE;
    private static final Handler main=new Handler(Looper.getMainLooper());
    private static String undoBook="",undoKey="",status="";
    private static long expires;

    private static PendingIntent command(Context ctx,String book,String action,String key,String snapshot){
        Intent intent=new Intent(ctx,QuickWidget.class).setAction(action)
                .setData(Uri.parse("ledger://quick/"+book+"/"+key)).putExtra("snapshot",snapshot);
        return PendingIntent.getBroadcast(ctx,0,intent,FLAGS);
    }

    static void refresh(Context ctx){
        AppWidgetManager manager=AppWidgetManager.getInstance(ctx);
        ComponentName provider=new ComponentName(ctx,QuickWidget.class);
        if(manager.getAppWidgetIds(provider).length==0)return;
        RemoteViews root=new RemoteViews(ctx.getPackageName(),R.layout.quick_widget);
        Intent open=new Intent(ctx,LedgerActivity.class).setAction(MANAGE).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent manage=PendingIntent.getActivity(ctx,2,open,FLAGS);
        boolean hidden=Privacy.maskWidgets(ctx),locked=Privacy.locked(ctx);
        android.database.sqlite.SQLiteDatabase db=Books.get(ctx).getReadableDatabase();
        String book=Catalog.current(db);
        boolean undo=book.equals(undoBook)&&!locked&&!undoKey.isEmpty()&&SystemClock.elapsedRealtime()<expires;
        root.setTextViewText(R.id.quick_title,undo?(hidden?"已记一笔":status):hidden?"快捷记账":Catalog.title(db)+" · 快捷记账");
        root.setTextViewText(R.id.quick_action,undo?"撤销":"管理 ›");
        root.setOnClickPendingIntent(R.id.quick_title,manage);
        root.setOnClickPendingIntent(R.id.quick_action,undo?command(ctx,book,UNDO,undoKey,""):manage);
        root.setOnClickPendingIntent(R.id.quick_empty,manage);
        try{
            JSONArray items=locked?new JSONArray():Books.get(ctx).savedRows(false);
            if(locked)root.setTextViewText(R.id.quick_empty,"解锁后查看快捷模板");
            root.removeAllViews(R.id.quick_grid);
            root.setViewVisibility(R.id.quick_empty,items.length()==0?android.view.View.VISIBLE:android.view.View.GONE);
            root.setViewVisibility(R.id.quick_grid,items.length()==0?android.view.View.GONE:android.view.View.VISIBLE);
            if(items.length()>0){
                for(int i=0;i<Math.min(4,items.length());i++){
                    JSONObject item=items.getJSONObject(i);
                    String name=item.getString("category"),note=item.getString("note");
                    String sign=item.getString("kind").equals("out")?"−":"+";
                    RemoteViews cell=new RemoteViews(ctx.getPackageName(),R.layout.quick_item);
                    cell.setImageViewResource(R.id.quick_icon,MonthWidget.icon(name));
                    cell.setTextViewText(R.id.quick_name,hidden||note.isEmpty()?name:note);
                    cell.setTextViewText(R.id.quick_amount,hidden?"••••":sign+BigDecimal.valueOf(item.getLong("cents"),2).toPlainString());
                    cell.setOnClickPendingIntent(R.id.quick_item,command(ctx,book,RECORD,item.getString("uid"),item.toString()));
                    root.addView(R.id.quick_grid,cell);
                }
            }
        }catch(JSONException e){Log.e("Ledger","Could not load quick templates",e);}
        manager.updateAppWidget(provider,root);
    }

    @Override public void onUpdate(Context ctx,AppWidgetManager manager,int[] ids){refresh(ctx);}

    @Override public void onReceive(Context context,Intent intent){
        String action=intent.getAction();
        if(!RECORD.equals(action)&&!UNDO.equals(action)){
            super.onReceive(context,intent);
            return;
        }
        if(intent.getData()==null||Privacy.locked(context))return;
        Context ctx=context.getApplicationContext();
        String key=intent.getData().getLastPathSegment();
        if(intent.getData().getPathSegments().size()!=2){refresh(ctx);return;}
        String book=intent.getData().getPathSegments().get(0);
        boolean undo=UNDO.equals(action);
        if(undo&&(!book.equals(undoBook)||!undoKey.equals(key)||SystemClock.elapsedRealtime()>=expires)){
            refresh(ctx);
            return;
        }
        PendingResult pending=goAsync();
        DailyBackup.worker.execute(()->{
            try{
                Books books=Books.get(ctx);
                JSONObject row=null;
                android.database.sqlite.SQLiteDatabase db=books.getWritableDatabase();
                db.beginTransaction();
                try{
                    if(!book.equals(Catalog.current(db)))throw new IllegalStateException("changed book");
                    if(undo){
                        if(!books.remove(key))throw new IllegalStateException("missing entry");
                    }else{
                        row=books.quickSave(key,intent.getStringExtra("snapshot"));
                        if(row==null)throw new IllegalStateException("changed template");
                    }
                    db.setTransactionSuccessful();
                }finally{db.endTransaction();}
                final JSONObject saved=row;
                main.post(()->{
                    try{undoBook=book;feedback(ctx,saved);}
                    finally{pending.finish();}
                });
                DailyBackup.worker.execute(()->new DailyBackup(ctx).run());
            }catch(Exception e){
                main.post(()->{
                    try{
                        Toast.makeText(ctx,undo?"撤销失败，请查看明细":"模板已变化或未能保存，请重试",Toast.LENGTH_SHORT).show();
                        refresh(ctx);
                    }finally{pending.finish();}
                });
            }
        });
    }

    private static void feedback(Context ctx,JSONObject row){
        String key=row==null?"":row.optString("entryUid");
        undoKey=key;
        expires=SystemClock.elapsedRealtime()+5000;
        if(row==null){
            Toast.makeText(ctx,"已撤销",Toast.LENGTH_SHORT).show();
        }else{
            status=(row.optBoolean("duplicate")?"可能重复 · ":"已记 ")+row.optString("category")+" "+Books.money(row.optLong("cents"));
        }
        // End the broadcast immediately so the launcher can send Undo during this window.
        if(row!=null)main.postDelayed(()->{
            if(undoKey.equals(key)){
                undoKey="";
                refresh(ctx);
            }
        },5000);
        refresh(ctx);
        MonthWidget.refresh(ctx);
        UiSounds sounds=new UiSounds(ctx);
        sounds.cue(row==null?"erase":"saved");
        main.postDelayed(sounds::release,600);
    }
}
