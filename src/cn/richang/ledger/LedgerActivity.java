package cn.richang.ledger;

import android.app.Activity;
import android.os.Bundle;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsetsController;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import java.io.*;
import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.provider.DocumentsContract;
import java.time.LocalDate;
import java.util.concurrent.ExecutorService;
import android.webkit.*;
import org.json.*;

public class LedgerActivity extends Activity {
    static final String ADD="cn.richang.ledger.ADD";
    private WebView screen;
    private Privacy privacy;
    private UiSounds sounds;
    private boolean pendingRules,ready, pendingAdd, pendingReplace, pendingTemplates;
    private OnBackInvokedCallback backCallback;
    private static final ExecutorService fileWorker=DailyBackup.worker;
    private static final int RESTORE=802, STORAGE_ACCESS=805;
    private DailyBackup daily;
    private LedgerFiles files;
    private Bundle pendingStorage;
    private String posterData,posterYear;
    private void savePoster(String year,String encoded){
        if(Privacy.masked(this)||privacy.closed()||!year.matches("[1-9][0-9]{3}")||encoded.length()>5000000){
            evaluate("posterDone(false)");return;
        }
        if(Build.VERSION.SDK_INT<29&&checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)!=PackageManager.PERMISSION_GRANTED){
            posterData=encoded;posterYear=year;
            requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE},843);
            return;
        }
        fileWorker.execute(()->{
            File temp=null;
            try{
                byte[] png=android.util.Base64.decode(encoded,android.util.Base64.NO_WRAP);
                if(png.length<24||java.nio.ByteBuffer.wrap(png).getLong()!=0x89504e470d0a1a0aL)
                    throw new IOException("PNG");
                temp=File.createTempFile("poster-",".tmp",getCacheDir());
                try(OutputStream out=new FileOutputStream(temp)){out.write(png);}
                LedgerFiles.Saved saved=files.publish(temp,LedgerFiles.name(year+"年度账单",".png"),"image/png",null);
                message("已保存到 "+LedgerFiles.FOLDER+saved.name);
                evaluate("posterDone(true)");
            }catch(Exception e){message("海报保存失败，请检查下载目录和存储空间");evaluate("posterDone(false)");}
            finally{if(temp!=null)temp.delete();}
        });
    }
    private volatile Uri lastExportUri;
    private volatile String lastExportMime, lastExportName;
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        daily=new DailyBackup(this);
        files=new LedgerFiles(this);
        if(state!=null){
            pendingStorage=state.getBundle("pendingStorage");
            pendingReplace=state.getBoolean("pendingReplace",false);
        }
        pendingAdd=ADD.equals(getIntent().getAction());
        pendingTemplates=QuickWidget.MANAGE.equals(getIntent().getAction());
        pendingRules="cn.richang.ledger.RULES".equals(getIntent().getAction());
        screen=new WebView(this);
        sounds=new UiSounds(this);
        setVolumeControlStream(android.media.AudioManager.STREAM_MUSIC);
        screen.setSoundEffectsEnabled(false);
        screen.getSettings().setJavaScriptEnabled(true);
        screen.getSettings().setAllowContentAccess(false);
        screen.getSettings().setBlockNetworkLoads(true);
        screen.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){return true;}
            @Override public void onPageFinished(WebView view,String url){
                ready=true;
                openPending();
                checkRecurring();
            }
        });
        screen.setWebChromeClient(new WebChromeClient());
        screen.addJavascriptInterface(new Bridge(),"Ledger");
        privacy=new Privacy(this,screen);
        applySystemBars(getResources().getConfiguration());
        screen.loadUrl("file:///android_asset/index.html");
        if(Build.VERSION.SDK_INT>=33){
            backCallback=this::handleBackNavigation;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT,backCallback);
        }
    }
    @SuppressWarnings("deprecation")
    private void applySystemBars(Configuration config){
        boolean dark=(config.uiMode & Configuration.UI_MODE_NIGHT_MASK)==Configuration.UI_MODE_NIGHT_YES;
        getWindow().setStatusBarColor(Color.parseColor(dark?"#3B321E":"#FFE17C"));
        getWindow().setNavigationBarColor(Color.parseColor(dark?"#151517":"#FFFFFF"));
        if(Build.VERSION.SDK_INT>=30){
            WindowInsetsController controller=getWindow().getDecorView().getWindowInsetsController();
            if(controller!=null){
                int flags=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(dark?0:flags,flags);
            }
        }else{
            View decor=getWindow().getDecorView();
            int vis=decor.getSystemUiVisibility();
            int lightFlags=View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            decor.setSystemUiVisibility(dark?(vis & ~lightFlags):(vis | lightFlags));
        }
    }
    @Override public void onConfigurationChanged(Configuration newConfig){
        super.onConfigurationChanged(newConfig);
        applySystemBars(newConfig);
    }
    private void openPending() {
        if(ready && pendingRules && screen!=null){
            pendingRules=false;
            getIntent().setAction(null);
            Uri source=getIntent().getData();
            String book=source==null?null:source.getLastPathSegment();
            if(book!=null&&!book.equals(Catalog.current(Books.get(this).getReadableDatabase())))
                screen.evaluateJavascript("openLibrary()",null);
            else screen.evaluateJavascript("openQuickTemplates();if(topPage()?.type==='templates'){topPage().mode='rules';renderRoute()}",null);
        }
        if(ready && pendingTemplates && screen!=null){
            pendingTemplates=false;
            getIntent().setAction(null);
            screen.evaluateJavascript("openQuickTemplates()",null);
        }
        if(ready && pendingAdd && screen!=null) {
            sounds.cue("navigate");
            pendingAdd=false; getIntent().setAction(null);
            screen.evaluateJavascript("startNew()",null);
        }
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent); setIntent(intent);
        pendingAdd=ADD.equals(intent.getAction());
        pendingTemplates=QuickWidget.MANAGE.equals(intent.getAction());
        pendingRules="cn.richang.ledger.RULES".equals(intent.getAction());
        openPending();
    }
    private void handleBackNavigation(){
        sounds.cue("back");
        if(privacy.closed()||screen==null){finish();return;}
        screen.evaluateJavascript("window.handleBack ? handleBack() : false",result->{
            if(!"true".equals(result)){
                if(Build.VERSION.SDK_INT>=33)finish();
                else super.onBackPressed();
            }
        });
    }
    @SuppressWarnings("deprecation")
    @Override public void onBackPressed(){
        handleBackNavigation();
    }
    @Override protected void onDestroy(){
        if(Build.VERSION.SDK_INT>=33 && backCallback!=null){
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
            backCallback=null;
        }
        privacy.cancel();
        sounds.release();
        if(screen!=null){
            if(screen.getParent() instanceof ViewGroup)((ViewGroup)screen.getParent()).removeView(screen);
            screen.removeJavascriptInterface("Ledger");
            screen.stopLoading();
            screen.destroy();
            screen=null;
        }
        super.onDestroy();
    }
    @Override protected void onResume(){
        super.onResume();
        privacy.resume();
        if(ready)checkRecurring();
    }
    @Override protected void onPause(){privacy.pause();super.onPause();}
    @Override protected void onStop(){privacy.stop();super.onStop();}
    private void checkRecurring(){
        fileWorker.execute(()->{
            try{
                int added=RecurringJob.process(getApplicationContext());
                evaluate("refreshLedger("+added+")");
            }catch(RuntimeException e){
                android.util.Log.e("Ledger","Could not check recurring entries",e);
                message("周期记账检查失败，请稍后重试");
            }
            daily.run();
        });
    }
    private void queueBackup(){
        fileWorker.execute(()->{
            daily.run();
            runOnUiThread(()->{if(ready&&!isDestroyed()&&screen!=null)screen.evaluateJavascript("refreshBackupStatus()",null);});
        });
    }
    @Override protected void onSaveInstanceState(Bundle state){
        super.onSaveInstanceState(state);
        state.putBundle("pendingStorage",pendingStorage);
        state.putBoolean("pendingReplace",pendingReplace);
    }
    private void evaluate(String js){
        runOnUiThread(()->{if(ready&&!isDestroyed()&&screen!=null)screen.evaluateJavascript(js,null);});
    }
    private void message(String status){
        runOnUiThread(()->Toast.makeText(getApplicationContext(),status,Toast.LENGTH_LONG).show());
    }
    private void otherBackup(boolean replace){
        pendingReplace=replace;
        Intent file=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
        file.putExtra(DocumentsContract.EXTRA_INITIAL_URI,DocumentsContract.buildDocumentUri(
            "com.android.externalstorage.documents","primary:"+LedgerFiles.FOLDER.substring(0,LedgerFiles.FOLDER.length()-1)));
        try{startActivityForResult(file,RESTORE);}
        catch(android.content.ActivityNotFoundException e){pendingReplace=false;message("无法打开系统文件选择器");}
    }
    @Override protected void onActivityResult(int task,int result,Intent data){
        super.onActivityResult(task,result,data);
        if(task==Privacy.CREDENTIAL){privacy.result(result);return;}
        if(task==RESTORE){
            boolean replace=pendingReplace;
            pendingReplace=false;
            if(result==RESULT_OK && data!=null && data.getData()!=null){
                Uri selected=data.getData();
                String book=Catalog.current(Books.get(this).getReadableDatabase());
                evaluate("restoreBusy(true)");
                fileWorker.execute(()->restore(selected,replace,book));
            }
        }
    }
    private void restore(Uri uri,boolean replace,String book){
        try(InputStream in=getContentResolver().openInputStream(uri)){
            String status=Transfers.restore(Books.get(this).getWritableDatabase(),in,replace,book);
            runOnUiThread(()->MonthWidget.refresh(getApplicationContext()));
            runOnUiThread(()->QuickWidget.refresh(getApplicationContext()));
            evaluate("resetBookState()");checkRecurring();message(status);
        }catch(Exception e){evaluate("restoreBusy(false)");message("导入失败，请检查备份文件是否完整或已移动");}
    }
    private void export(String type,String start,String end,String search,String book){
        File stage=null;
        try{
            boolean backup="backup".equals(type);
            boolean all=start==null||start.isEmpty()||end==null||end.isEmpty();
            String prefix=backup?"账本备份":(all?"账目明细-全部":"账目明细-"+LocalDate.parse(start)+"至"+LocalDate.parse(end));
            stage=File.createTempFile("export-",".tmp",getCacheDir());
            try(OutputStream out=new FileOutputStream(stage)){
                if(backup)Transfers.backup(Books.get(this).getReadableDatabase(),out);
                else Transfers.report(Books.get(this).getReadableDatabase(),out,start,end,search,book);
            }
            LedgerFiles.Saved saved=files.publish(stage,LedgerFiles.name(prefix,backup?".ledger":".csv"),
                    backup?"application/octet-stream":"text/csv",null);
            boolean canShare="content".equals(saved.uri.getScheme());
            if(canShare){
                lastExportUri=saved.uri;
                lastExportMime=backup?"application/octet-stream":"text/csv";
                lastExportName=saved.name;
            }
            getSharedPreferences("exports",0).edit().putString("last",saved.name).apply();
            evaluate((backup?"refreshBackupStatus();if($('filesPanel').open)requestBackupCheck();":"refreshBackupStatus();")
                    +"if(window.onExportSaved)onExportSaved("+JSONObject.quote(saved.name)+","+canShare+")");
            message("已保存到 "+LedgerFiles.FOLDER+saved.name);
        }catch(Exception e){message("导出失败，请检查手机存储空间和下载目录");}
        finally{if(stage!=null)stage.delete();}
    }
    private void storageAction(Bundle request){
        if(Build.VERSION.SDK_INT<29 && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)!=PackageManager.PERMISSION_GRANTED){
            if(pendingStorage!=null)return;
            pendingStorage=request;
            requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE},STORAGE_ACCESS);
            return;
        }
        dispatchStorage(request);
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){
        super.onRequestPermissionsResult(code,permissions,results);
        if(code==843){
            String data=posterData;
            posterData=null;
            if(data!=null&&results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)savePoster(posterYear,data);
            else {message("未保存，请允许访问下载目录");evaluate("posterDone(false)");}
            return;
        }
        if(code==842){
            if(results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)checkRecurring();
            else {message("未获通知权限，周期记账仍正常执行");checkRecurring();}
            return;
        }
        if(code!=STORAGE_ACCESS)return;
        Bundle request=pendingStorage;pendingStorage=null;
        if(request!=null && results.length>0 && results[0]==PackageManager.PERMISSION_GRANTED)dispatchStorage(request);
        else {message("访问下载目录需要存储权限");evaluate("showBackupLibrary(null);setBackupCheck('访问下载目录需要存储权限')");}
    }
    private void dispatchStorage(Bundle request){
        String type=request.getString("type");
        fileWorker.execute(()->{
            if("on".equals(type)){daily.enabled(true);daily.run();sendBackupCheck();return;}
            if("list".equals(type)){
                try{evaluate("showBackupLibrary("+files.backups().toString()+")");}
                catch(Exception e){evaluate("showBackupLibrary(null)");}
                return;
            }
            export(type,request.getString("start"),request.getString("end"),request.getString("search"),request.getString("book"));
        });
    }
    private void requestStorage(String type,String start,String end,String search){
        Bundle request=new Bundle();request.putString("type",type);request.putString("start",start);
        request.putString("book",Catalog.current(Books.get(this).getReadableDatabase()));
        request.putString("end",end);request.putString("search",search);
        runOnUiThread(()->storageAction(request));
    }
    private void sendBackupCheck(){evaluate("setBackupCheck("+JSONObject.quote(daily.check())+")");}
    private final class Bridge {
        @JavascriptInterface public String bookTitle(){
            return Catalog.title(Books.get(LedgerActivity.this).getReadableDatabase());
        }
        @JavascriptInterface public String books(){
            try{return Catalog.list(Books.get(LedgerActivity.this).getReadableDatabase(),
                    java.time.YearMonth.now().toString()).toString();}
            catch(Exception ex){return "null";}
        }
        @JavascriptInterface public boolean changeBook(String action,String id,String name){
            try{
                if(!Catalog.change(Books.get(LedgerActivity.this).getWritableDatabase(),action,id,name))return false;
            }catch(RuntimeException ex){return false;}
            queueBackup();
            runOnUiThread(()->{
                MonthWidget.refresh(getApplicationContext());
                QuickWidget.refresh(getApplicationContext());
            });
            return true;
        }
        @JavascriptInterface public boolean masked(){return Privacy.masked(LedgerActivity.this);}
        @JavascriptInterface public boolean protectedBook(){return Privacy.locked(LedgerActivity.this);}
        @JavascriptInterface public void mask(boolean value){runOnUiThread(()->privacy.mask(value));}
        @JavascriptInterface public void toggleLock(){runOnUiThread(()->privacy.authenticate(true));}
        @JavascriptInterface public boolean adjust(String uid,long refund,long paid){
            try{return dataChanged(Books.get(LedgerActivity.this).adjust(uid,refund,paid));}
            catch(RuntimeException e){return false;}
        }
        @JavascriptInterface public String cachedRates(){return new ExchangeRates(LedgerActivity.this).cached();}
        @JavascriptInterface public void updateRates(){
            ExchangeRates.worker.execute(()->{
                try{RatesJob.schedule(LedgerActivity.this);}
                catch(RuntimeException ex){android.util.Log.w("Ledger","Daily rate job unavailable",ex);}
                ExchangeRates rates=new ExchangeRates(LedgerActivity.this);
                String error=rates.refresh();
                evaluate("receiveRates("+rates.cached()+","+JSONObject.quote(error)+")");
            });
        }
        @JavascriptInterface public void rateSource(){runOnUiThread(()->{
            try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://www.exchangerate-api.com")));}
            catch(android.content.ActivityNotFoundException e){message("请在浏览器访问 www.exchangerate-api.com");}
        });}
        @JavascriptInterface public void checkBackup(){
            fileWorker.execute(()->sendBackupCheck());
        }
        @JavascriptInterface public String loadDraft(){return Books.get(LedgerActivity.this).draft();}
        @JavascriptInterface public void storeDraft(String data){Books.get(LedgerActivity.this).draft(data);}
        @JavascriptInterface public long monthlyBudget(){return Books.get(LedgerActivity.this).monthlyBudget();}
        @JavascriptInterface public boolean setMonthlyBudget(long cents){
            boolean ok=Books.get(LedgerActivity.this).setMonthlyBudget(cents);
            if(ok){queueBackup();runOnUiThread(()->MonthWidget.refresh(LedgerActivity.this));}
            return ok;
        }
        @JavascriptInterface public String entry(long id){
            try{return Books.get(LedgerActivity.this).byId(id).toString();}
            catch(JSONException ex){return "[]";}
        }
        @JavascriptInterface public String pins(String kind){return Books.get(LedgerActivity.this).pins(kind).toString();}
        @JavascriptInterface public String categoryOrder(String kind){return Books.get(LedgerActivity.this).order(kind).toString();}
        @JavascriptInterface public boolean reorder(String kind,String order,String moved,boolean pinned){
            try{Books.get(LedgerActivity.this).reorder(kind,new JSONArray(order),moved,pinned);}
            catch(Exception e){return false;}
            queueBackup();return true;
        }
        @JavascriptInterface public void pin(String kind,String name,boolean pinned){
            Books.get(LedgerActivity.this).pin(kind,name,pinned);queueBackup();
        }
        @JavascriptInterface public String backupStatus(){return daily.status();}
        @JavascriptInterface public String lastExport(){return getSharedPreferences("exports",0).getString("last","");}
        @JavascriptInterface public boolean canShareLastExport(){return lastExportUri!=null&&lastExportMime!=null;}
        @JavascriptInterface public void shareLastExport(){
            Uri uri=lastExportUri;String mime=lastExportMime,name=lastExportName;
            if(uri==null||mime==null){message("请先导出一份备份或明细");return;}
            runOnUiThread(()->{
                Intent send=new Intent(Intent.ACTION_SEND).setType(mime)
                    .putExtra(Intent.EXTRA_STREAM,uri)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                send.setClipData(android.content.ClipData.newRawUri(name!=null?name:"",uri));
                try{startActivity(Intent.createChooser(send,"分享 "+(name!=null?name:"导出文件")));}
                catch(android.content.ActivityNotFoundException e){message("未找到可分享的应用");}
            });
        }
        @JavascriptInterface public void autoBackup(String action){
            if("on".equals(action))requestStorage("on","","","");
            else if("off".equals(action))fileWorker.execute(()->{daily.enabled(false);sendBackupCheck();});
            else if("retry".equals(action))fileWorker.execute(()->{daily.run();sendBackupCheck();});
        }
        @JavascriptInterface public void importBackup(String uri){importBackup(uri,false);}
        @JavascriptInterface public void importBackup(String uri,boolean replace){
            String book=Catalog.current(Books.get(LedgerActivity.this).getReadableDatabase());
            evaluate("restoreBusy(true)");
            fileWorker.execute(()->{
                try{
                    JSONArray available=files.backups();
                    for(int i=0;i<available.length();i++)if(uri.equals(available.getJSONObject(i).getString("uri"))){
                        restore(Uri.parse(uri),replace,book);return;
                    }
                }catch(Exception ignored){}
                evaluate("restoreBusy(false)");
                message("找不到这份备份，请重新打开备份列表");
            });
        }
        @JavascriptInterface public void transfer(String type,String start,String end,String search){
            if("other".equals(type)){runOnUiThread(()->otherBackup(false));return;}
            if("other_replace".equals(type)){runOnUiThread(()->otherBackup(true));return;}
            boolean validReport="report".equals(type)&&((start.isEmpty()&&end.isEmpty())||start.compareTo(end)<=0);
            if("list".equals(type)||"backup".equals(type)||validReport)
                requestStorage(type,start,end,search);
        }
        @JavascriptInterface public String range(String start,String end,String search){
            try{return Books.get(LedgerActivity.this).range(start,end,search).toString();}
            catch(Exception ex){return "null";}
        }
        @JavascriptInterface public String hiddenCategories(String kind){return Books.get(LedgerActivity.this).hidden(kind).toString();}
        @JavascriptInterface public boolean hideCategory(String kind,String name,boolean hide){
            boolean changed=Books.get(LedgerActivity.this).hide(kind,name,hide);
            if(changed)queueBackup();return changed;
        }
        @JavascriptInterface public void sound(String name){
            runOnUiThread(()->sounds.cue(name));
        }
        @JavascriptInterface public String list(String period,String search) {
            try {return Books.get(LedgerActivity.this).entries(period,search).toString();}
            catch(Exception ex){return "null";}
        }
        @JavascriptInterface public String monthlyTotals(){
            try {return Books.get(LedgerActivity.this).monthlyTotals().toString();}
            catch(Exception ex){return "null";}
        }
        @JavascriptInterface public String categories(String kind){return Books.get(LedgerActivity.this).categories(kind).toString();}
        @JavascriptInterface public boolean changeCategory(String kind,String from,String to){
            boolean changed=Books.get(LedgerActivity.this).changeCategory(kind,from,to);
            if(changed)queueBackup();
            if(changed && !from.isEmpty() && !to.isEmpty())runOnUiThread(()->{
                MonthWidget.refresh(LedgerActivity.this);
                QuickWidget.refresh(getApplicationContext());
            });
            return changed;
        }
        @JavascriptInterface public String recentNotes(String query,int limit){
            return Books.get(LedgerActivity.this).recentNotes(query,limit).toString();
        }
        @JavascriptInterface public boolean removeNote(String note){
            boolean removed=Books.get(LedgerActivity.this).removeNote(note);
            if(removed)queueBackup();
            return removed;
        }
        @JavascriptInterface public boolean duplicate(long id){
            try{return Books.get(LedgerActivity.this).duplicate(id);}
            catch(RuntimeException e){return false;}
        }
        @JavascriptInterface public String recurring(){
            try{return Recurring.list(Books.get(LedgerActivity.this).getReadableDatabase()).toString();}
            catch(Exception e){return "null";}
        }
        @JavascriptInterface public boolean remindersEnabled(){
            return RecurringJob.notificationsEnabled(LedgerActivity.this);
        }
        @JavascriptInterface public void notificationSettings(){
            runOnUiThread(()->{
                try{
                    startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,getPackageName()));
                }catch(android.content.ActivityNotFoundException e){message("请在系统设置中开启账本通知");}
            });
        }
        @JavascriptInterface public void checkDue(){checkRecurring();}
        @JavascriptInterface public boolean updateRecurring(String action,String json){
            try{
                org.json.JSONObject request=new JSONObject(json);
                android.database.sqlite.SQLiteDatabase db=Books.get(LedgerActivity.this).getWritableDatabase();
                LocalDate today=LocalDate.now();
                boolean ok="save".equals(action)?Recurring.save(db,request,today):
                        Recurring.change(db,request.getString("uid"),action,today);
                if(ok){
                    if("save".equals(action)&&request.optInt("lead")>0&&Build.VERSION.SDK_INT>=33&&
                        checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){
                        runOnUiThread(()->requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},842));
                    }
                    checkRecurring();
                }
                return ok;
            }catch(Exception e){return false;}
        }
        @JavascriptInterface public void poster(String year,String encoded){
            runOnUiThread(()->savePoster(year,encoded));
        }
        @JavascriptInterface public int saveBatch(String json){
            try{
                int result=Books.get(LedgerActivity.this).saveBatch(new JSONArray(json));
                queueBackup();
                runOnUiThread(()->MonthWidget.refresh(LedgerActivity.this));
                return result;
            }catch(Exception e){return 0;}
        }
        @JavascriptInterface public long save(String json){
            long id;
            try { id=Books.get(LedgerActivity.this).save(new JSONObject(json)); }
            catch(Exception ex){return 0;}
            queueBackup();runOnUiThread(()->MonthWidget.refresh(LedgerActivity.this));return id;
        }
        private boolean dataChanged(boolean changed) {
            if(changed){
                queueBackup();
                runOnUiThread(()->MonthWidget.refresh(LedgerActivity.this));
            }
            return changed;
        }
        @JavascriptInterface public boolean remove(String uid){
            try{return dataChanged(Books.get(LedgerActivity.this).remove(uid));}
            catch(RuntimeException e){return false;}
        }
        @JavascriptInterface public boolean restoreDeleted(String uid){
            try{return dataChanged(Books.get(LedgerActivity.this).restoreDeleted(uid));}
            catch(RuntimeException e){return false;}
        }
        @JavascriptInterface public String savedRows(boolean bin){
            try{return Books.get(LedgerActivity.this).savedRows(bin).toString();}
            catch(Exception e){return "null";}
        }
        private void templatesChanged(){
            queueBackup();
            runOnUiThread(()->QuickWidget.refresh(getApplicationContext()));
        }
        @JavascriptInterface public boolean saveTemplate(String json){
            try{
                boolean saved=Books.get(LedgerActivity.this).storeTemplate(new JSONObject(json));
                if(saved)templatesChanged();
                return saved;
            }catch(Exception e){return false;}
        }
        @JavascriptInterface public boolean deleteTemplate(String uid){
            try{
                int count=Books.get(LedgerActivity.this).getWritableDatabase().delete("templates",Catalog.SCOPE+" AND uid=?",new String[]{uid});
                if(count>0)templatesChanged();
                return count>0;
            }catch(RuntimeException e){return false;}
        }
        @JavascriptInterface public boolean sortTemplates(String json){
            try{
                boolean saved=Books.get(LedgerActivity.this).sortTemplates(new JSONArray(json));
                if(saved)templatesChanged();
                return saved;
            }catch(Exception e){return false;}
        }
        @JavascriptInterface public String limits(){
            try{return Books.get(LedgerActivity.this).limits().toString();}
            catch(Exception e){return "null";}
        }
        @JavascriptInterface public boolean setLimit(String name,long cents){
            try{
                boolean saved=Books.get(LedgerActivity.this).setLimit(name,cents);
                if(saved)queueBackup();
                return saved;
            }catch(RuntimeException e){return false;}
        }
    }
}
