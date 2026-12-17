package ir.kavirsales;

import java.io.*;
import java.util.*;
import java.util.zip.*;
import org.xmlpull.v1.XmlPullParser;
import android.util.Xml;

final class Sheet {
 static List<String[]> read(InputStream stream) throws Exception {
   Map<String,byte[]> files=new HashMap<>();
   try(ZipInputStream zip=new ZipInputStream(new BufferedInputStream(stream))){
     int bytes=0;
     for(ZipEntry e;(e=zip.getNextEntry())!=null;){
       ByteArrayOutputStream data=new ByteArrayOutputStream();
       byte[] buf=new byte[8192];
       for(int n;(n=zip.read(buf))!=-1;){
         if((bytes+=n)>10000000)throw new IOException();
         data.write(buf,0,n);
       }
       if(e.getName().matches("xl/(sharedStrings|worksheets/sheet1)\\.xml"))files.put(e.getName(),data.toByteArray());
     }
   }
   ArrayList<String> strings=new ArrayList<>();
   ArrayList<String[]> rows=new ArrayList<>();
   for(String path:new String[]{"xl/sharedStrings.xml","xl/worksheets/sheet1.xml"}){
     if(!files.containsKey(path))continue;
     XmlPullParser xml=Xml.newPullParser();
     xml.setInput(new ByteArrayInputStream(files.get(path)),"UTF-8");
     boolean shared=path.contains("shared");
     String type="",value="";
     String[] row=null;
     int col=-1;
     for(int event;(event=xml.nextToken())!=XmlPullParser.END_DOCUMENT;){
       if(event==XmlPullParser.DOCDECL||event==XmlPullParser.ENTITY_REF)throw new IOException();
       String tag=xml.getName();
       if(event==XmlPullParser.START_TAG){
         if("row".equals(tag)){row=new String[6];Arrays.fill(row,"");}
         if("si".equals(tag))value="";
         if("c".equals(tag)){
           String ref=xml.getAttributeValue(null,"r");
           col=ref!=null&&ref.matches("[A-F][0-9]+")?ref.charAt(0)-65:-1;
           type=xml.getAttributeValue(null,"t");value="";
         }
         if("f".equals(tag))throw new IOException();
         if("t".equals(tag)||"v".equals(tag))value+=xml.nextText();
       }else if(event==XmlPullParser.END_TAG){
         if(shared&&"si".equals(tag))strings.add(value);
         if("c".equals(tag)&&col>=0&&row!=null)row[col]=("s".equals(type)?strings.get(Integer.parseInt(value)):value).trim();
         if("row".equals(tag)&&row!=null&&!String.join("",row).isEmpty())rows.add(row);
       }
     }
   }
   if(rows.size()<2||!Arrays.equals(rows.remove(0),new String[]{"نام و نام خانوادگی","کد ملی","کد ورود روزانه","سایز","مدل","تعداد"}))throw new IOException();
   return rows;
 }
}
