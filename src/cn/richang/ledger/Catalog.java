package cn.richang.ledger;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONException;
import java.util.UUID;

/** The selected book lives in SQLite, so changes, restore and UI reads share a transaction boundary. */
final class Catalog {
    static final String ID="(SELECT id FROM books WHERE selected=1)";
    static final String SCOPE="book_id="+ID;
    static final String[] TABLES={"entries","category_list","hidden_categories","pins","category_order",
            "note_history","settings","templates","recurring","trash","editor_draft"};

    private static String newId(){return UUID.randomUUID().toString().replace("-","");}

    private static void table(SQLiteDatabase db,String name,String fields,String columns,boolean upgrade){
        // All identifiers and column lists here are compile-time constants.
        String table=upgrade?"next_"+name:name;
        db.execSQL("CREATE TABLE "+table+"(book_id TEXT NOT NULL,"+fields+")");
        if(upgrade){
            db.execSQL("INSERT INTO "+table+"(book_id,"+columns+") SELECT "+ID+","+columns+" FROM "+name+" ORDER BY rowid");
            db.execSQL("DROP TABLE "+name);
            db.execSQL("ALTER TABLE "+table+" RENAME TO "+name);
        }
    }

    static void schema(SQLiteDatabase db,boolean upgrade){
        if(!upgrade){
            db.execSQL("CREATE TABLE backup_revision(value INTEGER NOT NULL)");
            db.execSQL("INSERT INTO backup_revision VALUES(0)");
        }
        db.execSQL("CREATE TABLE books(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE,selected INTEGER NOT NULL,folded INTEGER NOT NULL)");
        db.execSQL("CREATE UNIQUE INDEX selected_book ON books(selected) WHERE selected=1");
        db.execSQL("INSERT INTO books VALUES(?, '日常账本',1,0)",new Object[]{newId()});
        String detail="day TEXT NOT NULL,kind TEXT NOT NULL,category TEXT NOT NULL,cents INTEGER NOT NULL CHECK(cents>0),"+
                "note TEXT NOT NULL,tag TEXT NOT NULL DEFAULT '',refund INTEGER NOT NULL DEFAULT 0,reimbursement INTEGER NOT NULL DEFAULT 0";
        String cols="day,kind,category,cents,note,tag,refund,reimbursement";
        table(db,"entries","id INTEGER PRIMARY KEY,uid TEXT,"+detail+",created_ms INTEGER NOT NULL DEFAULT 0,UNIQUE(book_id,uid)",
                "id,uid,"+cols+",created_ms",upgrade);
        table(db,"trash","uid TEXT NOT NULL,"+detail+",deleted_at INTEGER NOT NULL,PRIMARY KEY(book_id,uid)",
                "uid,"+cols+",deleted_at",upgrade);
        for(String t:new String[]{"category_list","hidden_categories","pins","category_order"}){
            boolean sorted=t.equals("category_order");
            table(db,t,"kind TEXT NOT NULL,name TEXT NOT NULL,"+(sorted?"position INTEGER NOT NULL DEFAULT 0,":"")+
                    "PRIMARY KEY(book_id,kind,name)",sorted?"kind,name,position":"kind,name",upgrade);
        }
        table(db,"note_history","seq INTEGER PRIMARY KEY,note TEXT NOT NULL,UNIQUE(book_id,note)","seq,note",upgrade);
        table(db,"editor_draft","id INTEGER NOT NULL CHECK(id=1),data TEXT NOT NULL,PRIMARY KEY(book_id,id)","id,data",upgrade);
        table(db,"settings","key TEXT NOT NULL,value TEXT NOT NULL,PRIMARY KEY(book_id,key)","key,value",upgrade);
        String item="uid TEXT NOT NULL,kind TEXT NOT NULL,category TEXT NOT NULL,cents INTEGER NOT NULL,note TEXT NOT NULL,";
        table(db,"templates",item+"position INTEGER NOT NULL,PRIMARY KEY(book_id,uid)","uid,kind,category,cents,note,position",upgrade);
        table(db,"recurring",item+"frequency TEXT NOT NULL,anchor TEXT NOT NULL,until_day TEXT NOT NULL,through_day TEXT NOT NULL,"+
                "paused INTEGER NOT NULL,lead INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(book_id,uid)",
                "uid,kind,category,cents,note,frequency,anchor,until_day,through_day,paused,lead",upgrade);
        db.execSQL("CREATE INDEX entry_date ON entries(book_id,day)");
        db.execSQL("CREATE TRIGGER assign_entry_uid AFTER INSERT ON entries WHEN new.uid IS NULL BEGIN "+
                "UPDATE entries SET uid=lower(hex(randomblob(16))) WHERE id=new.id; END");
        db.execSQL("CREATE TRIGGER clear_restored AFTER INSERT ON entries WHEN new.uid IS NOT NULL BEGIN "+
                "DELETE FROM trash WHERE book_id=new.book_id AND uid=new.uid; END");
        for(String table:TABLES)if(!table.equals("trash")&&!table.equals("editor_draft"))revision(db,table);
        revision(db,"books");
        db.execSQL("UPDATE backup_revision SET value=value+1");
    }
    static boolean pristine(SQLiteDatabase db){
        try(Cursor c=db.rawQuery("SELECT value FROM backup_revision",null)){
            if(!c.moveToFirst()||c.getLong(0)!=1)return false;
        }
        for(String table:TABLES){
            try(Cursor c=db.rawQuery("SELECT 1 FROM "+table+" LIMIT 1",null)){
                if(c.moveToFirst())return false;
            }
        }
        return true;
    }
    private static void revision(SQLiteDatabase db,String table){
        for(String op:new String[]{"INSERT","UPDATE","DELETE"})
            db.execSQL("CREATE TRIGGER revision_"+table+"_"+op+" AFTER "+op+" ON "+table+
                    " BEGIN UPDATE backup_revision SET value=value+1; END");
    }
    static String current(SQLiteDatabase db){
        try(Cursor c=db.rawQuery("SELECT id FROM books WHERE selected=1",null)){
            if(!c.moveToFirst())throw new IllegalStateException("No active book");
            return c.getString(0);
        }
    }
    static String title(SQLiteDatabase db){
        try(Cursor c=db.rawQuery("SELECT name FROM books WHERE selected=1",null)){
            return c.moveToFirst()?c.getString(0):"";
        }
    }
    static void select(SQLiteDatabase db,String id){
        db.execSQL("UPDATE books SET selected=0 WHERE selected=1");
        db.execSQL("UPDATE books SET selected=1,folded=0 WHERE id=?",new Object[]{id});
        if(!current(db).equals(id))throw new IllegalArgumentException();
    }
    static boolean exists(SQLiteDatabase db,String id){
        try(Cursor c=db.rawQuery("SELECT 1 FROM books WHERE id=?",new String[]{id})){return c.moveToFirst();}
    }
    static boolean taken(SQLiteDatabase db,String name){
        try(Cursor c=db.rawQuery("SELECT 1 FROM books WHERE name=?",new String[]{name})){return c.moveToFirst();}
    }
    static boolean validName(String name){
        return !name.trim().isEmpty()&&name.length()<=20&&!name.matches("(?s).*\\p{Cntrl}.*");
    }
    static boolean change(SQLiteDatabase db,String action,String id,String name){
        db.beginTransaction();
        try{
            name=name.trim();
            if("create".equals(action)){
                if(!validName(name)||taken(db,name))return false;
                id=newId();
                db.execSQL("INSERT INTO books VALUES(?,?,0,0)",new Object[]{id,name});
                select(db,id);
            }else if(!exists(db,id))return false;
            else if("switch".equals(action))select(db,id);
            else if("rename".equals(action)){
                if(!validName(name))return false;
                db.execSQL("UPDATE books SET name=? WHERE id=?",new Object[]{name,id});
            }else if(("fold".equals(action)||"show".equals(action))&&!current(db).equals(id)){
                db.execSQL("UPDATE books SET folded=? WHERE id=?",new Object[]{action.equals("fold")?1:0,id});
            }else return false;
            db.setTransactionSuccessful();
            return true;
        }finally{db.endTransaction();}
    }
    static JSONArray list(SQLiteDatabase db,String month)throws JSONException{
        JSONArray result=new JSONArray();
        try(Cursor c=db.rawQuery("SELECT b.id,b.name,b.selected,b.folded,count(e.id),"+
                "SUM(CASE WHEN e.kind='in' THEN cents ELSE 0 END),"+
                "SUM(CASE WHEN e.kind='out' THEN cents-refund-reimbursement ELSE 0 END) "+
                "FROM books b LEFT JOIN entries e ON e.book_id=b.id AND e.day BETWEEN ? AND ? "+
                "GROUP BY b.id ORDER BY b.rowid",new String[]{month+"-01",month+"-31"})){
            while(c.moveToNext())result.put(new JSONObject().put("id",c.getString(0)).put("name",c.getString(1))
                    .put("active",c.getLong(2)==1).put("folded",c.getLong(3)==1).put("count",c.getLong(4))
                    .put("income",c.getLong(5)).put("expense",c.getLong(6)));
        }
        return result;
    }
}
