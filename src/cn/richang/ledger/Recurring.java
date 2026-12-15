package cn.richang.ledger;

import android.content.ContentValues;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

final class Recurring {
    static final String SELECT = "SELECT uid,kind,category,cents,note,frequency,anchor,until_day,through_day,paused,lead FROM recurring";

    static void create(SQLiteDatabase db) {
        db.execSQL("ALTER TABLE entries ADD COLUMN created_ms INTEGER NOT NULL DEFAULT 0");
        db.execSQL("CREATE TABLE recurring(uid TEXT PRIMARY KEY,kind TEXT NOT NULL,category TEXT NOT NULL,"+
                "cents INTEGER NOT NULL,note TEXT NOT NULL,frequency TEXT NOT NULL,anchor TEXT NOT NULL,"+
                "until_day TEXT NOT NULL,through_day TEXT NOT NULL,paused INTEGER NOT NULL)");
        for(String op:new String[]{"INSERT","UPDATE","DELETE"})
            db.execSQL("CREATE TRIGGER revision_recurring_"+op+" AFTER "+op+
                    " ON recurring BEGIN UPDATE backup_revision SET value=value+1; END");
    }

    // Derive each date from the original anchor so a short February never changes later months.
    static LocalDate next(LocalDate anchor,String frequency,LocalDate from) {
        if(!from.isAfter(anchor))return anchor;
        switch(frequency){
            case "day": return from;
            case "week": return anchor.plusWeeks((ChronoUnit.DAYS.between(anchor,from)+6)/7);
            case "month":
                long months=ChronoUnit.MONTHS.between(YearMonth.from(anchor),YearMonth.from(from));
                LocalDate month=anchor.plusMonths(months);
                return month.isBefore(from)?anchor.plusMonths(months+1):month;
            case "year":
                int years=from.getYear()-anchor.getYear();
                LocalDate year=anchor.plusYears(years);
                return year.isBefore(from)?anchor.plusYears(years+1):year;
            default: throw new IllegalArgumentException("frequency");
        }
    }

    private static LocalDate date(String text){
        LocalDate day=LocalDate.parse(text);
        if(day.getYear()<1000||day.getYear()>9999||!day.toString().equals(text))throw new IllegalArgumentException("date");
        return day;
    }

    private static int lead(int days){
        if(days!=0&&days!=1&&days!=3&&days!=7)throw new IllegalArgumentException("lead");
        return days;
    }
    static LocalDate reminderDate(LocalDate due,int days,LocalDate today){
        if(days==0||!due.isAfter(today)||today.isBefore(due.minusDays(days)))return null;
        return due;
    }

    static boolean save(SQLiteDatabase db,JSONObject rule,LocalDate today) throws JSONException {
        String uid=rule.optString("uid","");
        String kind=rule.getString("kind"),category=rule.getString("category").trim();
        String note=rule.getString("note").trim(),frequency=rule.getString("frequency");
        String anchor=rule.getString("anchor"),until=rule.optString("until","");
        long cents=rule.getLong("cents");
        validate(kind,category,cents,note,frequency,anchor,until);
        ContentValues values=new ContentValues();
        values.put("kind",kind);
        values.put("category",category);
        values.put("cents",cents);
        values.put("note",note);
        values.put("frequency",frequency);
        values.put("anchor",anchor);
        values.put("until_day",until);
        values.put("lead",lead(rule.optInt("lead",0)));
        if(uid.isEmpty()){
            values.put("book_id",Catalog.current(db));
            values.put("uid",UUID.randomUUID().toString().replace("-",""));
            values.put("through_day",today.minusDays(1).toString());
            values.put("paused",0);
            db.insertOrThrow("recurring",null,values);
            return true;
        }
        // New frequencies apply from today, never retroactively to the previous interval.
        db.beginTransaction();
        try{
            db.execSQL("UPDATE recurring SET through_day=max(through_day,?) WHERE "+Catalog.SCOPE+" AND uid=?",
                    new Object[]{today.minusDays(1).toString(),uid});
            if(db.update("recurring",values,Catalog.SCOPE+" AND uid=?",new String[]{uid})!=1)return false;
            db.setTransactionSuccessful();
            return true;
        }finally{db.endTransaction();}
    }

    private static void validate(String kind,String category,long cents,String note,String frequency,String anchor,String until){
        LocalDate start=date(anchor);
        if(!kind.matches("in|out")||category.trim().isEmpty()||category.length()>16||cents<1||cents>99999999999L||
                note.length()>300||!frequency.matches("day|week|month|year")||
                (!until.isEmpty()&&date(until).isBefore(start)))throw new IllegalArgumentException("rule");
    }

    static void restore(SQLiteDatabase db,JSONArray row,String book) throws JSONException {
        String uid=row.getString(1),kind=row.getString(2),category=row.getString(3);
        long cents=Long.parseLong(row.getString(4));
        String note=row.getString(5),frequency=row.getString(6),anchor=row.getString(7);
        String until=row.getString(8),through=row.getString(9),paused=row.getString(10);
        validate(kind,category,cents,note,frequency,anchor,until);
        date(through);
        if((row.length()!=11&&row.length()!=12)||!uid.matches("[0-9a-f]{32}")||!paused.matches("[01]"))throw new IllegalArgumentException("rule");
        db.execSQL("INSERT OR IGNORE INTO recurring VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                new Object[]{book,uid,kind,category,cents,note,frequency,anchor,until,through,paused,row.length()==11?0:lead(Integer.parseInt(row.getString(11)))});
        db.execSQL("UPDATE recurring SET through_day=? WHERE book_id=? AND uid=? AND through_day<?",new Object[]{through,book,uid,through});
    }

    static boolean change(SQLiteDatabase db,String uid,String action,LocalDate today){
        if("delete".equals(action))return db.delete("recurring",Catalog.SCOPE+" AND uid=?",new String[]{uid})==1;
        if(!"pause".equals(action)&&!"resume".equals(action))return false;
        boolean resume="resume".equals(action);
        if(resume)db.execSQL("UPDATE recurring SET through_day=max(through_day,?) WHERE "+Catalog.SCOPE+" AND uid=? AND paused=1",
                new Object[]{today.minusDays(1).toString(),uid});
        ContentValues values=new ContentValues();
        values.put("paused",resume?0:1);
        return db.update("recurring",values,Catalog.SCOPE+" AND uid=?",new String[]{uid})==1;
    }

    private static final String WITH_BOOK=SELECT.replace(" FROM recurring",",book_id,(SELECT name FROM books WHERE id=book_id) FROM recurring");
    static JSONArray list(SQLiteDatabase db) throws JSONException {return list(db,false);}
    static JSONArray list(SQLiteDatabase db,boolean all) throws JSONException {
        JSONArray result=new JSONArray();
        try(Cursor c=db.rawQuery(WITH_BOOK+(all?"":" WHERE "+Catalog.SCOPE)+" ORDER BY paused,rowid",null)){
            while(c.moveToNext()){
                LocalDate due=next(date(c.getString(6)),c.getString(5),date(c.getString(8)).plusDays(1));
                String end=c.getString(7);
                boolean finished=due.getYear()>9999||(!end.isEmpty()&&due.isAfter(date(end)));
                result.put(new JSONObject().put("book",c.getString(11)).put("title",c.getString(12)).put("uid",c.getString(0)).put("kind",c.getString(1))
                        .put("category",c.getString(2)).put("cents",c.getLong(3)).put("note",c.getString(4))
                        .put("frequency",c.getString(5)).put("anchor",c.getString(6)).put("until",end)
                        .put("next",finished?"":due.toString()).put("lead",c.getLong(10)).put("paused",c.getLong(9)!=0));
            }
        }
        return result;
    }

    // Write entries and progress in one transaction. The same occurrence has the same uid on every device.
    static int run(SQLiteDatabase db,LocalDate today){
        int added=0;
        java.util.List<String[]> progress=new java.util.ArrayList<>();
        db.beginTransaction();
        try{
            try(Cursor c=db.rawQuery(WITH_BOOK+" WHERE paused=0 AND anchor<=? AND through_day<? AND "+
                    "(until_day='' OR through_day<until_day) ORDER BY rowid",new String[]{today.toString(),today.toString()})){
                while(c.moveToNext()){
                    LocalDate anchor=date(c.getString(6)),until=c.getString(7).isEmpty()?today:date(c.getString(7));
                    LocalDate end=until.isBefore(today)?until:today;
                    String frequency=c.getString(5),uid=c.getString(0);
                    LocalDate due=next(anchor,frequency,date(c.getString(8)).plusDays(1));
                    if(due.isAfter(end)&&!end.toString().equals(c.getString(7)))continue;
                    while(!due.isAfter(end)){
                        String key=UUID.nameUUIDFromBytes((uid+"/"+due).getBytes(StandardCharsets.UTF_8)).toString().replace("-","");
                        db.execSQL("INSERT OR IGNORE INTO entries(book_id,uid,day,kind,category,cents,note,created_ms) "+
                                "SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM trash WHERE book_id=? AND uid=?)",
                                new Object[]{c.getString(11),key,due.toString(),c.getString(1),c.getString(2),c.getLong(3),c.getString(4),System.currentTimeMillis(),c.getString(11),key});
                        try(Cursor count=db.rawQuery("SELECT changes()",null)){
                            if(count.moveToFirst())added+=count.getLong(0);
                        }
                        due=next(anchor,frequency,due.plusDays(1));
                    }
                    progress.add(new String[]{end.toString(),c.getString(11),uid});
                }
            }
            for(String[] update:progress)db.execSQL("UPDATE recurring SET through_day=? WHERE book_id=? AND uid=?",update);
            db.setTransactionSuccessful();
            return added;
        }finally{db.endTransaction();}
    }
}
