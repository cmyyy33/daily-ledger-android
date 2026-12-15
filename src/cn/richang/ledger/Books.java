package cn.richang.ledger;

import android.content.*;
import android.database.Cursor;
import android.database.sqlite.*;
import org.json.*;
import java.time.LocalDate;
import java.math.BigDecimal;
import java.util.Arrays;

final class Books extends SQLiteOpenHelper {
    private static final String SCOPE=Catalog.SCOPE;
    private static Books shared;
    static synchronized Books get(Context context) {
        if (shared == null) shared = new Books(context.getApplicationContext());
        return shared;
    }
    private Books(Context context) { super(context, "daily.db", null, 13); }
    @Override public void onConfigure(SQLiteDatabase db) {
        super.onConfigure(db);
        db.enableWriteAheadLogging();
    }
    private void createSortTable(SQLiteDatabase db){
        db.execSQL("CREATE TABLE category_order(kind TEXT NOT NULL,name TEXT NOT NULL,position INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(kind,name))");
        for(String op:new String[]{"INSERT","UPDATE","DELETE"})
            db.execSQL("CREATE TRIGGER revision_order_"+op+" AFTER "+op+" ON category_order BEGIN UPDATE backup_revision SET value=value+1; END");
    }
    private void createSettingsTable(SQLiteDatabase db){
        db.execSQL("CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)");
        for(String op:new String[]{"INSERT","UPDATE","DELETE"})
            db.execSQL("CREATE TRIGGER revision_settings_"+op+" AFTER "+op+" ON settings BEGIN UPDATE backup_revision SET value=value+1; END");
    }
    private void createEditorTables(SQLiteDatabase db){
        db.execSQL("CREATE TABLE editor_draft(id INTEGER PRIMARY KEY CHECK(id=1),data TEXT NOT NULL)");
        db.execSQL("CREATE TABLE pins(kind TEXT NOT NULL,name TEXT NOT NULL,PRIMARY KEY(kind,name))");
        for(String op:new String[]{"INSERT","UPDATE","DELETE"})
            db.execSQL("CREATE TRIGGER revision_pins_"+op+" AFTER "+op+" ON pins BEGIN UPDATE backup_revision SET value=value+1; END");
    }
    private void createTools(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE trash(uid TEXT PRIMARY KEY,day TEXT NOT NULL,kind TEXT NOT NULL," +
                "category TEXT NOT NULL,cents INTEGER NOT NULL,note TEXT NOT NULL,tag TEXT NOT NULL,deleted_at INTEGER NOT NULL)");
        db.execSQL("CREATE TABLE templates(uid TEXT PRIMARY KEY,kind TEXT NOT NULL,category TEXT NOT NULL," +
                "cents INTEGER NOT NULL,note TEXT NOT NULL,position INTEGER NOT NULL)");
        for(String op:new String[]{"INSERT","UPDATE","DELETE"})
            db.execSQL("CREATE TRIGGER revision_templates_"+op+" AFTER "+op+
                    " ON templates BEGIN UPDATE backup_revision SET value=value+1; END");
        // Merging a backup may bring back an entry that is still in the local bin.
        db.execSQL("CREATE TRIGGER clear_restored AFTER INSERT ON entries WHEN new.uid IS NOT NULL " +
                "BEGIN DELETE FROM trash WHERE uid=new.uid; END");
    }
    private void purgeExpired(SQLiteDatabase db) {
        db.delete("trash","deleted_at<=?",new String[]{Long.toString(System.currentTimeMillis()-30L*86400000)});
    }
    @Override public void onOpen(SQLiteDatabase db) {
        super.onOpen(db);
        if(!db.isReadOnly())purgeExpired(db);
    }
    private void createRevision(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE backup_revision(value INTEGER NOT NULL)");
        db.execSQL("INSERT INTO backup_revision VALUES(0)");
        for(String table:new String[]{"entries","category_list","hidden_categories","note_history"}){
            for(String op:new String[]{"INSERT","UPDATE","DELETE"})
                db.execSQL("CREATE TRIGGER revision_"+table+"_"+op+" AFTER "+op+" ON "+table+" BEGIN UPDATE backup_revision SET value=value+1; END");
        }
    }
    private void createTransferSchema(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE hidden_categories(kind TEXT NOT NULL,name TEXT NOT NULL,PRIMARY KEY(kind,name))");
        db.execSQL("ALTER TABLE entries ADD COLUMN uid TEXT");
        db.execSQL("UPDATE entries SET uid=lower(hex(randomblob(16)))");
        db.execSQL("CREATE UNIQUE INDEX entry_uid ON entries(uid)");
        db.execSQL("CREATE TRIGGER assign_entry_uid AFTER INSERT ON entries WHEN new.uid IS NULL BEGIN UPDATE entries SET uid=lower(hex(randomblob(16))) WHERE id=new.id; END");
    }
    private void createCategoryList(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE category_list(kind TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY(kind,name))");
    }
    private void createNoteHistory(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE note_history(seq INTEGER PRIMARY KEY, note TEXT NOT NULL UNIQUE)");
    }
    @Override public void onCreate(SQLiteDatabase db) {
        Catalog.schema(db,false);
    }
    private static void addAdjustments(SQLiteDatabase db){
        for(String table:new String[]{"entries","trash"}){
            db.execSQL("ALTER TABLE "+table+" ADD COLUMN refund INTEGER NOT NULL DEFAULT 0");
            db.execSQL("ALTER TABLE "+table+" ADD COLUMN reimbursement INTEGER NOT NULL DEFAULT 0");
        }
        db.execSQL("ALTER TABLE recurring ADD COLUMN lead INTEGER NOT NULL DEFAULT 0");
    }

    boolean adjust(String uid,long refund,long reimbursement){
        if(refund<0||reimbursement<0||refund>99999999999L||reimbursement>99999999999L)return false;
        ContentValues values=new ContentValues();
        values.put("refund",refund);
        values.put("reimbursement",reimbursement);
        return getWritableDatabase().update("entries",values,SCOPE+" AND uid=? AND kind='out' AND cents>=?",
                new String[]{uid,Long.toString(refund+reimbursement)})==1;
    }
    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        if (oldVersion < 2) db.execSQL("ALTER TABLE entries ADD COLUMN tag TEXT NOT NULL DEFAULT ''");
        if (oldVersion < 3) createNoteHistory(db);
        if (oldVersion < 4) {
            createCategoryList(db);
            db.execSQL("INSERT INTO category_list(kind,name) SELECT DISTINCT kind,category FROM entries");
        }
        if(oldVersion<5)createTransferSchema(db);
        if(oldVersion<6 && newVersion>=6)createRevision(db);
        if(oldVersion<7 && newVersion>=7)createEditorTables(db);
        if(oldVersion<8 && newVersion>=8)createSortTable(db);
        if(oldVersion<9 && newVersion>=9){
            if(oldVersion>=8){
                db.execSQL("ALTER TABLE category_order ADD COLUMN position INTEGER NOT NULL DEFAULT 0");
                db.execSQL("UPDATE category_order SET position=rowid");
            }
            createSettingsTable(db);
        }
        if(oldVersion<10 && newVersion>=10)createTools(db);
        if(oldVersion<11 && newVersion>=11)Recurring.create(db);
        if(oldVersion<12 && newVersion>=12)addAdjustments(db);
        if(oldVersion<13 && newVersion>=13)Catalog.schema(db,true);
    }
    static String group(String category) {
        switch(category) {
            case "早餐": case "午餐": case "晚餐": return "餐饮";
            default: return category;
        }
    }
    private long writeEntry(SQLiteDatabase db,JSONObject data) throws Exception {
        String day = data.getString("day");
        if (!LocalDate.parse(day).toString().equals(day) || day.length()!=10) throw new IllegalArgumentException();
        String kind = data.getString("kind"), category = data.getString("category").trim(), note = data.getString("note").trim();
        long cents = data.getLong("cents");
        if ((!kind.equals("out") && !kind.equals("in")) || category.isEmpty() || category.length()>16 ||
                note.length()>300 || cents<=0 || cents>99999999999L) throw new IllegalArgumentException();
        ContentValues values = new ContentValues();
        values.put("day",day); values.put("kind",kind); values.put("category",category);
        values.put("cents",cents); values.put("note",note);
        long id = data.optLong("id",0);
        if (id == 0) {
            values.put("created_ms",System.currentTimeMillis());
            values.put("book_id",Catalog.current(db));
            id=db.insertOrThrow("entries", null, values);
        }
        else if (db.update("entries", values, SCOPE+" AND id=? AND uid=? AND refund+reimbursement<=CAST(? AS INTEGER)",
                new String[]{Long.toString(id),data.getString("uid"),Long.toString(kind.equals("in")?0:cents)})!=1) throw new IllegalArgumentException();
        if (!note.isEmpty()) db.execSQL("INSERT OR REPLACE INTO note_history(book_id,note) VALUES("+Catalog.ID+",?)",new Object[]{note});
        return id;
    }
    long save(JSONObject data) throws Exception {
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try{
            long id=writeEntry(db,data);
            db.execSQL("DELETE FROM editor_draft WHERE "+SCOPE);
            db.setTransactionSuccessful();
            return id;
        }finally{db.endTransaction();}
    }

    // A confirmed batch is insert-only and must never discard a keypad draft.
    int saveBatch(JSONArray items) throws Exception {
        if(items.length()<1||items.length()>20)throw new IllegalArgumentException();
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try{
            boolean repeated=false;
            for(int i=0;i<items.length();i++){
                JSONObject item=items.getJSONObject(i);
                if(item.has("id"))throw new IllegalArgumentException();
                long id=writeEntry(db,item);
                if(duplicate(id))repeated=true;
            }
            db.setTransactionSuccessful();
            return repeated?2:1;
        }finally{db.endTransaction();}
    }
    boolean duplicate(long id){
        String sql="SELECT 1 FROM entries current JOIN entries prior ON prior.book_id=current.book_id AND prior.day=current.day "+
                "AND prior.kind=current.kind AND prior.category=current.category AND prior.cents=current.cents "+
                "WHERE current."+SCOPE+" AND current.id=? AND prior.id<current.id AND current.created_ms>0 AND prior.created_ms>0 "+
                "AND current.created_ms-prior.created_ms BETWEEN 0 AND 120000 LIMIT 1";
        try(Cursor c=getReadableDatabase().rawQuery(sql,new String[]{Long.toString(id)})){
            return c.moveToFirst();
        }
    }

    JSONObject quickSave(String uid,String snapshot) throws JSONException {
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try{
            JSONObject template=null;
            JSONArray all=savedRows(false);
            for(int i=0;i<all.length();i++){
                JSONObject item=all.getJSONObject(i);
                if(uid.equals(item.getString("uid"))){template=item;break;}
            }
            if(template==null||!template.toString().equals(snapshot))return null;
            String note=template.getString("note");
            ContentValues entry=new ContentValues();
            entry.put("kind",template.getString("kind"));
            entry.put("category",template.getString("category"));
            entry.put("day",LocalDate.now().toString());
            entry.put("cents",template.getLong("cents"));
            entry.put("note",note);
            entry.put("created_ms",System.currentTimeMillis());
            String key=java.util.UUID.randomUUID().toString().replace("-","");
            entry.put("uid",key);
            entry.put("book_id",Catalog.current(db));
            long id=db.insertOrThrow("entries",null,entry);
            if(!note.isEmpty())db.execSQL("INSERT OR REPLACE INTO note_history(book_id,note) VALUES("+Catalog.ID+",?)",new Object[]{note});
            template.put("entryUid",key).put("duplicate",duplicate(id));
            db.setTransactionSuccessful();
            return template;
        }finally{db.endTransaction();}
    }

    void draft(String data){
        if(data.isEmpty())getWritableDatabase().execSQL("DELETE FROM editor_draft WHERE "+SCOPE);
        else getWritableDatabase().execSQL("INSERT OR REPLACE INTO editor_draft(book_id,id,data) VALUES("+Catalog.ID+",1,?)",new Object[]{data});
    }
    String draft(){
        try(Cursor c=getReadableDatabase().rawQuery("SELECT data FROM editor_draft WHERE "+SCOPE+" AND id=1",null)){
            return c.moveToFirst()?c.getString(0):"";
        }
    }
    long monthlyBudget(){
        try(Cursor c=getReadableDatabase().rawQuery("SELECT value FROM settings WHERE "+SCOPE+" AND key='monthly_budget_cents'",null)){
            return c.moveToFirst()?Long.parseLong(c.getString(0)):0L;
        }catch(Exception ignored){return 0L;}
    }
    boolean setMonthlyBudget(long cents){
        if(cents<0 || cents>99999999999L)return false;
        SQLiteDatabase db=getWritableDatabase();
        if(cents==0)db.delete("settings",SCOPE+" AND key=?",new String[]{"monthly_budget_cents"});
        else db.execSQL("INSERT OR REPLACE INTO settings(book_id,key,value) VALUES("+Catalog.ID+",'monthly_budget_cents',?)",new Object[]{Long.toString(cents)});
        return true;
    }
    JSONArray byId(long id)throws JSONException{return queryEntries("id=?",new String[]{Long.toString(id)},"");}
    JSONArray recentNotes(String query,int limit) {
        JSONArray result = new JSONArray();
        try (Cursor c=getReadableDatabase().rawQuery(
                "SELECT note FROM note_history WHERE "+SCOPE+" AND instr(lower(note),lower(?))>0 ORDER BY seq DESC LIMIT ?",
                new String[]{query,Integer.toString(Math.max(1,limit))})) {
            while(c.moveToNext())result.put(c.getString(0));
        }
        return result;
    }
    boolean removeNote(String note) {
        if (note == null || note.isEmpty()) return false;
        return getWritableDatabase().delete("note_history", SCOPE+" AND note=?", new String[]{note}) > 0;
    }
    static void appendSearch(StringBuilder sql, java.util.List<String> args, String search) {
        if (search == null) return;
        String raw = search.trim();
        if (raw.isEmpty()) return;
        sql.append(" AND (instr(lower(note),lower(?))>0 OR instr(lower(category),lower(?))>0"
                + " OR (kind='out' AND category IN ('早餐','午餐','晚餐') AND instr('餐饮',?)>0)");
        args.add(raw);
        args.add(raw);
        args.add(raw);
        String clean = raw.replace("¥", "").replace("￥", "").replace(",", "").trim();
        try {
            if (clean.matches("\\d{1,9}\\.?")) {
                long yuan = Long.parseLong(clean.replace(".", ""));
                sql.append(" OR CAST(cents-refund-reimbursement AS INTEGER) BETWEEN ? AND ?");
                args.add(Long.toString(yuan * 100L));
                args.add(Long.toString(yuan * 100L + 99L));
            } else if (clean.matches("\\d{0,9}\\.\\d{1,2}")) {
                long exact = new BigDecimal(clean).movePointRight(2).longValueExact();
                sql.append(" OR CAST(cents-refund-reimbursement AS INTEGER)=?");
                args.add(Long.toString(exact));
            }
        } catch (RuntimeException ignored) {}
        sql.append(")");
    }
    JSONArray entries(String period, String search) throws JSONException {
        return queryEntries("day LIKE ?",new String[]{period+"%"},search);
    }
    JSONArray range(String start,String end,String search) throws JSONException {
        if(start==null||start.isEmpty()||end==null||end.isEmpty())
            return queryEntries("1=1",new String[]{},search);
        return queryEntries("day BETWEEN ? AND ?",new String[]{start,end},search);
    }
    private JSONArray queryEntries(String condition,String[] baseArgs,String search) throws JSONException {
        JSONArray result = new JSONArray();
        StringBuilder sql = new StringBuilder("SELECT id, day, kind, category, cents-refund-reimbursement, note, tag, uid,cents,refund,reimbursement FROM entries WHERE "+SCOPE+" AND ").append(condition);
        java.util.ArrayList<String> args = new java.util.ArrayList<>(Arrays.asList(baseArgs));
        appendSearch(sql, args, search);
        sql.append(" ORDER BY day DESC,id DESC");
        try (Cursor cursor = getReadableDatabase().rawQuery(sql.toString(), args.toArray(new String[0]))) {
            while(cursor.moveToNext()) {
                String category = cursor.getString(3);
                result.put(new JSONObject().put("id",cursor.getLong(0)).put("day",cursor.getString(1))
                        .put("kind",cursor.getString(2)).put("category",category).put("group","out".equals(cursor.getString(2))?group(category):category)
                        .put("cents",cursor.getLong(4)).put("note",cursor.getString(5)).put("tag",cursor.getString(6)).put("uid",cursor.getString(7))
                        .put("original",cursor.getLong(8)).put("refund",cursor.getLong(9)).put("reimbursement",cursor.getLong(10)));
            }
        }
        return result;
    }
    JSONArray monthlyTotals() throws JSONException {
        JSONArray months = new JSONArray();
        String sql = "SELECT substr(day,1,7), SUM(CASE WHEN kind='in' THEN cents ELSE 0 END), "
                + "SUM(CASE WHEN kind='out' THEN cents-refund-reimbursement ELSE 0 END) FROM entries WHERE "+SCOPE+" GROUP BY substr(day,1,7) ORDER BY 1 DESC";
        try (Cursor c = getReadableDatabase().rawQuery(sql, null)) {
            while (c.moveToNext()) months.put(new JSONObject().put("month", c.getString(0))
                    .put("income", c.getLong(1)).put("expense", c.getLong(2)));
        }
        return months;
    }
    JSONArray categories(String kind) {
        return categoryNames("category_list",kind);
    }
    JSONArray hidden(String kind) {
        return categoryNames("hidden_categories",kind);
    }
    JSONArray pins(String kind){return categoryNames("pins",kind);}
    JSONArray order(String kind){
        JSONArray list = new JSONArray();
        try (Cursor c = getReadableDatabase().rawQuery("SELECT name FROM category_order WHERE "+SCOPE+" AND kind=? ORDER BY position ASC, rowid ASC",new String[]{kind})) {
            while(c.moveToNext()) list.put(c.getString(0));
        }
        return list;
    }
    void reorder(String kind,JSONArray names,String moved,boolean pinned)throws JSONException{
        if(!("out".equals(kind)||"in".equals(kind)))throw new IllegalArgumentException();
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try{
            boolean found=false;
            db.delete("category_order",SCOPE+" AND kind=?",new String[]{kind});
            for(int i=0;i<names.length();i++){
                String name=names.getString(i);
                if(name.isEmpty()||name.length()>16)throw new IllegalArgumentException();
                if(name.equals(moved))found=true;
                db.execSQL("INSERT OR REPLACE INTO category_order(book_id,kind,name,position) VALUES("+Catalog.ID+",?,?,?)",new Object[]{kind,name,i});
            }
            if(!found)throw new IllegalArgumentException();
            pin(kind,moved,pinned);
            db.setTransactionSuccessful();
        }finally{db.endTransaction();}
    }
    void pin(String kind,String name,boolean pinned){
        if(pinned)getWritableDatabase().execSQL("INSERT OR IGNORE INTO pins(book_id,kind,name) VALUES("+Catalog.ID+",?,?)",new Object[]{kind,name});
        else getWritableDatabase().delete("pins",SCOPE+" AND kind=? AND name=?",new String[]{kind,name});
    }
    boolean hide(String kind,String name,boolean hide) {
        if (!("in".equals(kind)||"out".equals(kind))||name.isEmpty()||name.length()>16)return false;
        SQLiteDatabase db=getWritableDatabase();
        if(hide)db.execSQL("INSERT OR IGNORE INTO hidden_categories(book_id,kind,name) VALUES("+Catalog.ID+",?,?)",new Object[]{kind,name});
        else if ("out".equals(kind) && "餐饮".equals(name)) {
            // Restoring the parent needs one selectable meal. Keep the user's other hidden meals.
            db.delete("hidden_categories", SCOPE+" AND kind='out' AND (name='餐饮' OR (name='早餐' AND " +
                    "(SELECT COUNT(*) FROM hidden_categories WHERE "+SCOPE+" AND kind='out' AND name IN ('早餐','午餐','晚餐'))=3))", null);
        } else if ("out".equals(kind) && "餐饮".equals(group(name))) {
            db.delete("hidden_categories",SCOPE+" AND kind='out' AND name IN (?, '餐饮')",new String[]{name});
        } else db.delete("hidden_categories",SCOPE+" AND kind=? AND name=?",new String[]{kind,name});
        return true;
    }
    private JSONArray categoryNames(String table,String kind) {
        JSONArray list = new JSONArray();
        try (Cursor c = getReadableDatabase().rawQuery("SELECT name FROM "+table+" WHERE "+SCOPE+" AND kind=? ORDER BY rowid",new String[]{kind})) {
            while(c.moveToNext()) list.put(c.getString(0));
        }
        return list;
    }
    boolean remove(String uid) {
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try {
            db.execSQL("INSERT INTO trash SELECT book_id,uid,day,kind,category,cents,note,tag,refund,reimbursement,? FROM entries WHERE "+SCOPE+" AND uid=?",
                    new Object[]{System.currentTimeMillis(),uid});
            if(db.delete("entries",SCOPE+" AND uid=?",new String[]{uid})!=1)return false;
            db.setTransactionSuccessful();
            return true;
        } finally {db.endTransaction();}
    }
    boolean restoreDeleted(String uid) {
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try {
            purgeExpired(db);
            ContentValues values=new ContentValues();
            try(Cursor c=db.rawQuery("SELECT book_id,uid,day,kind,category,cents,note,tag,refund,reimbursement FROM trash WHERE "+SCOPE+" AND uid=?",new String[]{uid})){
                if(!c.moveToFirst())return false;
                android.database.DatabaseUtils.cursorRowToContentValues(c,values);
            }
            // A new integer id avoids conflicts after a delete and another save.
            db.insertOrThrow("entries",null,values);
            db.setTransactionSuccessful();
            return true;
        } finally {db.endTransaction();}
    }
    JSONArray savedRows(boolean bin) throws JSONException {
        SQLiteDatabase db=getWritableDatabase();
        if(bin)purgeExpired(db);
        String sql=bin?"SELECT uid,kind,category,cents-refund-reimbursement,note,day,deleted_at FROM trash WHERE "+SCOPE+" ORDER BY deleted_at DESC":
                "SELECT uid,kind,category,cents,note FROM templates WHERE "+SCOPE+" ORDER BY position,rowid";
        JSONArray result=new JSONArray();
        try(Cursor c=db.rawQuery(sql,null)){
            while(c.moveToNext()){
                JSONObject row=new JSONObject().put("uid",c.getString(0)).put("kind",c.getString(1))
                        .put("category",c.getString(2)).put("cents",c.getLong(3)).put("note",c.getString(4));
                if(bin)row.put("day",c.getString(5)).put("deletedAt",c.getLong(6));
                result.put(row);
            }
        }
        return result;
    }
    boolean storeTemplate(JSONObject item) throws JSONException {
        String uid=item.optString("uid",""),kind=item.getString("kind");
        String category=item.getString("category").trim(),note=item.getString("note").trim();
        long cents=item.getLong("cents");
        if(!("in".equals(kind)||"out".equals(kind))||category.isEmpty()||category.length()>16||
                note.length()>300||cents<=0||cents>99999999999L)return false;
        SQLiteDatabase db=getWritableDatabase();
        if(uid.isEmpty()){
            db.execSQL("INSERT INTO templates SELECT "+Catalog.ID+",lower(hex(randomblob(16))),?,?,?,?,COALESCE(MAX(position),-1)+1 FROM templates WHERE "+SCOPE,
                    new Object[]{kind,category,cents,note});
            return true;
        }
        ContentValues values=new ContentValues();
        values.put("kind",kind);values.put("category",category);values.put("cents",cents);values.put("note",note);
        return db.update("templates",values,SCOPE+" AND uid=?",new String[]{uid})==1;
    }
    boolean sortTemplates(JSONArray ids) throws JSONException {
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try {
            try(Cursor count=db.rawQuery("SELECT COUNT(*) FROM templates WHERE "+SCOPE,null)){
                if(!count.moveToFirst()||count.getLong(0)!=ids.length())return false;
            }
            java.util.Set<String> seen=new java.util.HashSet<>();
            for(int i=0;i<ids.length();i++){
                String uid=ids.getString(i);
                ContentValues values=new ContentValues();
                values.put("position",i);
                if(!seen.add(uid)||db.update("templates",values,SCOPE+" AND uid=?",new String[]{uid})!=1)return false;
            }
            db.setTransactionSuccessful();
            return true;
        } finally {db.endTransaction();}
    }
    JSONObject limits() throws JSONException {
        JSONObject result=new JSONObject();
        try(Cursor c=getReadableDatabase().rawQuery("SELECT substr(key,7),CAST(value AS INTEGER) FROM settings WHERE "+SCOPE+" AND key GLOB 'limit:*'",null)){
            while(c.moveToNext())if(c.getLong(1)>0)result.put(c.getString(0),c.getLong(1));
        }
        return result;
    }
    boolean setLimit(String name,long cents){
        if(name.isEmpty()||name.length()>16||cents<0||cents>99999999999L)return false;
        String key="limit:"+group(name);
        SQLiteDatabase db=getWritableDatabase();
        if(cents==0)db.delete("settings",SCOPE+" AND key=?",new String[]{key});
        else db.execSQL("INSERT OR REPLACE INTO settings(book_id,key,value) VALUES("+Catalog.ID+",?,?)",new Object[]{key,Long.toString(cents)});
        return true;
    }
    boolean changeCategory(String kind,String from,String to) {
        if (!("in".equals(kind)||"out".equals(kind)) || to.length()>16 || (to.isEmpty() && from.isEmpty())) return false;
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try {
            if (!to.isEmpty()) {
                ContentValues values=new ContentValues();
                values.put("book_id",Catalog.current(db));values.put("kind",kind); values.put("name",to);
                db.insertOrThrow("category_list",null,values);
            }
            if (!from.isEmpty()) {
                String[] key={kind,from};
                if(db.delete("category_list",SCOPE+" AND kind=? AND name=?",key)!=1)return false;
                if(!to.isEmpty()) {
                    ContentValues values=new ContentValues();
                    values.put("category",to);
                    db.update("entries",values,SCOPE+" AND kind=? AND category=?",key);
                    db.update("templates",values,SCOPE+" AND kind=? AND category=?",key);
                    db.update("recurring",values,SCOPE+" AND kind=? AND category=?",key);
                    db.update("trash",values,SCOPE+" AND kind=? AND category=?",key);
                    if("out".equals(kind))db.execSQL("UPDATE OR REPLACE settings SET key=? WHERE "+SCOPE+" AND key=?",
                            new Object[]{"limit:"+to,"limit:"+from});
                    db.execSQL("UPDATE OR IGNORE pins SET name=? WHERE "+SCOPE+" AND kind=? AND name=?",new Object[]{to,kind,from});
                    db.execSQL("UPDATE OR IGNORE category_order SET name=? WHERE "+SCOPE+" AND kind=? AND name=?",new Object[]{to,kind,from});
                    db.execSQL("UPDATE OR IGNORE hidden_categories SET name=? WHERE "+SCOPE+" AND kind=? AND name=?",new Object[]{to,kind,from});
                }
                db.delete("pins",SCOPE+" AND kind=? AND name=?",key);
                db.delete("category_order",SCOPE+" AND kind=? AND name=?",key);
                db.delete("hidden_categories",SCOPE+" AND kind=? AND name=?",key);
            }
            db.setTransactionSuccessful();
            return true;
        } catch(SQLiteConstraintException ex) {
            return false;
        } finally {
            db.endTransaction();
        }
    }
    static String money(long cents) { return "¥" + BigDecimal.valueOf(cents,2).toPlainString(); }
}
