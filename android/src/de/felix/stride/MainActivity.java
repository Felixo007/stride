package de.felix.stride;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.*;
import org.json.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.*;
import java.util.concurrent.*;

public class MainActivity extends Activity {
 private WebView web;
 private final ExecutorService worker=Executors.newSingleThreadExecutor();
 private String token=null; private long tokenUntil=0;
 private ValueCallback<Uri[]> fileCallback;
 private byte[] exportBytes; private String exportMime;
 private final Object lock=new Object();
 private static final String ORIGIN="https://app.stride.local";
 @Override public void onCreate(Bundle state){
  super.onCreate(state);
  getWindow().setStatusBarColor(Color.rgb(17,21,21));getWindow().setNavigationBarColor(Color.rgb(17,21,21));
  getWindow().setDecorFitsSystemWindows(false);
  web=new WebView(this);web.setBackgroundColor(Color.rgb(17,21,21));setContentView(web);
  web.setOnApplyWindowInsetsListener((v,insets)->{android.graphics.Insets i=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.ime());v.setPadding(i.left,i.top,i.right,i.bottom);return insets;});
  WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);settings.setAllowFileAccess(false);settings.setAllowContentAccess(true);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);settings.setSupportZoom(false);settings.setMediaPlaybackRequiresUserGesture(true);
  android.webkit.CookieManager.getInstance().setAcceptCookie(false);
  WebView.setWebContentsDebuggingEnabled(false);
  web.addJavascriptInterface(new Bridge(),"StrideNative");
  web.setWebViewClient(new WebViewClient(){
   @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest request){
    Uri u=request.getUrl();if(!"https".equals(u.getScheme())||!"app.stride.local".equals(u.getHost()))return blocked();
    try{String p=u.getPath();if(p==null||p.equals("/"))p="/index.html";if(p.contains("..")||p.contains("\\")||!p.matches("/[a-zA-Z0-9_./-]+"))return blocked();
     String mime=p.endsWith(".html")?"text/html":p.endsWith(".css")?"text/css":p.endsWith(".mjs")||p.endsWith(".js")?"text/javascript":p.endsWith(".woff2")?"font/woff2":p.endsWith(".svg")?"image/svg+xml":"application/json";
     Map<String,String> headers=new HashMap<>();headers.put("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'");headers.put("X-Content-Type-Options","nosniff");
     return new WebResourceResponse(mime,"UTF-8",200,"OK",headers,getAssets().open("public"+p));
    }catch(Exception e){return blocked();}
   }
   @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){Uri u=request.getUrl();if(ORIGIN.equals(u.getScheme()+"://"+u.getHost()))return false;if("https".equals(u.getScheme()))try{startActivity(new Intent(Intent.ACTION_VIEW,u));}catch(Exception ignored){}return true;}
  });
  web.setWebChromeClient(new WebChromeClient(){
   @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> callback,FileChooserParams params){if(fileCallback!=null)fileCallback.onReceiveValue(null);fileCallback=callback;Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("application/json");try{startActivityForResult(i,41);return true;}catch(Exception e){fileCallback=null;return false;}}
  });
  web.loadUrl(ORIGIN+"/");
 }
 private WebResourceResponse blocked(){return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));}
 @Override public void onBackPressed(){web.evaluateJavascript("window.StrideBack ? window.StrideBack() : false",value->{if(!"true".equals(value))MainActivity.super.onBackPressed();});}
 @Override protected void onActivityResult(int request,int result,Intent intent){super.onActivityResult(request,result,intent);if(request==41&&fileCallback!=null){fileCallback.onReceiveValue(result==RESULT_OK&&intent!=null?new Uri[]{intent.getData()}:null);fileCallback=null;}if(request==42){final byte[] bytes=exportBytes;exportBytes=null;if(result==RESULT_OK&&intent!=null&&bytes!=null){Uri uri=intent.getData();worker.execute(()->{try(OutputStream out=getContentResolver().openOutputStream(uri)){out.write(bytes);}catch(Exception e){runOnUiThread(()->android.widget.Toast.makeText(this,"Datei konnte nicht gespeichert werden.",0).show());}});}}}
 private SecretKey vaultKey() throws Exception {KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);if(!ks.containsAlias("stride-vault")){KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");generator.init(new KeyGenParameterSpec.Builder("stride-vault",KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setRandomizedEncryptionRequired(true).build());generator.generateKey();}return (SecretKey)ks.getKey("stride-vault",null);}
 private String readVault(String name) throws Exception {File f=new File(getFilesDir(),name);if(!f.exists())return null;byte[] bytes;try(InputStream in=new FileInputStream(f)){bytes=in.readAllBytes();}if(bytes.length<13)throw new IOException("Beschädigtes Archiv");Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,vaultKey(),new GCMParameterSpec(128,Arrays.copyOfRange(bytes,0,12)));return new String(cipher.doFinal(Arrays.copyOfRange(bytes,12,bytes.length)),StandardCharsets.UTF_8);}
 private void writeVault(String name,String value) throws Exception {Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,vaultKey());File temp=new File(getFilesDir(),name+".tmp"),target=new File(getFilesDir(),name);try(OutputStream out=new FileOutputStream(temp)){out.write(cipher.getIV());out.write(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)));out.flush();}if(!temp.renameTo(target))throw new IOException("Archiv konnte nicht gespeichert werden.");}
 private JSONObject fresh() throws Exception {return new JSONObject("{\"version\":1,\"days\":{},\"activities\":{},\"raw\":{},\"completed\":{},\"errors\":[],\"settings\":{\"startDate\":\"2000-01-01\",\"detailed\":false,\"cycle\":false,\"goalHours\":10,\"raceDate\":\"\",\"raceName\":\"Mein Triathlon\",\"autoSync\":false,\"sleepTarget\":8},\"notes\":[],\"lastSync\":null}");}
 private JSONObject archive() throws Exception {String s=readVault("archive.enc");return s==null?fresh():new JSONObject(s);}
 private JSONObject validateArchive(JSONObject value) throws Exception {if(value.optInt("version")!=1||value.optJSONObject("days")==null||value.optJSONObject("activities")==null||value.optJSONObject("raw")==null||value.optJSONObject("completed")==null||value.optJSONObject("settings")==null)throw new IOException("Ungültiges STRIDE-Archiv.");return value;}
 private String accessToken(boolean force) throws Exception {if(!force&&token!=null&&System.currentTimeMillis()<tokenUntil)return token;String key=readVault("garmin-key.enc");if(key==null||key.isBlank())throw new ApiError(401,"Bitte deinen Garmin-Key in den Einstellungen hinterlegen.",null);byte[] bytes=http("POST","/personalapitoken-service/personal-api/personal-api-key/token","ApiKey "+key);String reply=new String(bytes,StandardCharsets.UTF_8).trim();long seconds=86400;if(reply.startsWith("{")){try{JSONObject value=new JSONObject(reply);token=value.optString("access_token",value.optString("accessToken",""));seconds=value.optLong("expires_in",value.optLong("expiresIn",86400));}catch(JSONException e){throw new IOException("Garmin hat ein unlesbares Zugriffstoken geliefert.");}}else if(reply.startsWith("\"")){try{Object parsed=new JSONTokener(reply).nextValue();token=parsed instanceof String?(String)parsed:"";}catch(JSONException e){throw new IOException("Garmin hat ein unlesbares Zugriffstoken geliefert.");}}else{token=reply;}if(token==null||token.isBlank()||token.matches(".*\\s.*"))throw new IOException("Garmin hat kein gültiges Zugriffstoken geliefert.");tokenUntil=System.currentTimeMillis()+Math.min(seconds>0?seconds:86400,86400)*1000-60000;return token;}
 private byte[] http(String method,String path,String auth) throws Exception {HttpsURLConnection c=(HttpsURLConnection)new URL("https://personal.connectapi.garmin.com"+path).openConnection();c.setRequestMethod(method);c.setInstanceFollowRedirects(false);c.setConnectTimeout(25000);c.setReadTimeout(60000);c.setRequestProperty("Authorization",auth);c.setRequestProperty("Accept","*/*");try{int code=c.getResponseCode();if(code==204)return new byte[0];if(code<200||code>=300)throw new ApiError(code,"Garmin-Abruf fehlgeschlagen ("+code+").",c.getHeaderField("Retry-After"));try(InputStream in=c.getInputStream()){return in.readAllBytes();}}finally{c.disconnect();}}
 private boolean allowed(String p){if(p==null||!p.startsWith("/")||p.contains("..")||p.contains("://")||p.contains("\\")||p.contains("#")||p.contains("%"))return false;String q=p.split("\\?",2)[0];return q.matches("/(activity-service/activity/[0-9]+(/workouts)?|activitylist-service/activities/search/activities|biometric-service/heartRateZones/v2|download-service/files/activity/[0-9]+|fitnessage-service/fitnessage/v2/[0-9-]+|goal-service/goal/user/effective/weightgoal/[0-9-]+/[0-9-]+|hrv-service/hrv/(daily/[0-9-]+/)?[0-9-]+|nutrition-service/food/logs/[0-9-]+|periodichealth-service/menstrualcycle/(summary|dayview)/[0-9-]+|sleep-service/sleep/(dailySleep|dailySleepSummariesByDate)|userprofile-service/userprofile/settings|usersummary-service/(stats/(hydration|steps|stress)/daily/[0-9-]+/[0-9-]+|usersummary/daily|v2/dailysummaries)|weight-service/weight/(all|range)/[0-9-]+/[0-9-]+|wellness-service/wellness/(bodyBattery/reports/daily|daily/spo2acclimation/[0-9-]+|dailyHeartRate)|wellnessactivity-service/activity/summary/range/[0-9-]+/[0-9-]+)");}
 private byte[] garmin(String p) throws Exception {if(!allowed(p))throw new IOException("Nicht erlaubter Garmin-Pfad.");try{return http("GET",p,"Bearer "+accessToken(false));}catch(ApiError e){if(e.status!=401)throw e;return http("GET",p,"Bearer "+accessToken(true));}}
 private void export(String name,String mime,byte[] bytes){runOnUiThread(()->{if(exportBytes!=null){android.widget.Toast.makeText(this,"Bitte den offenen Export zuerst abschließen.",0).show();return;}exportBytes=bytes;Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType(mime);i.putExtra(Intent.EXTRA_TITLE,name);try{startActivityForResult(i,42);}catch(Exception e){exportBytes=null;android.widget.Toast.makeText(this,"Kein Dateidialog verfügbar.",0).show();}});}
 private Object dispatch(String p,String method,JSONObject body) throws Exception {
  if(p.equals("/api/status")){JSONObject db=archive();String key=readVault("garmin-key.enc");return new JSONObject().put("configured",key!=null&&!key.isBlank()).put("native",true).put("running",false).put("label","Bereit · verschlüsselt auf diesem Gerät").put("lastSync",db.opt("lastSync"));}
  if(p.equals("/api/data")||p.equals("/api/export"))return archive();
  if(!method.equals("POST"))throw new IOException("Ungültige Anfrage.");
  if(p.equals("/api/key")){String key=body.optString("key","").trim();if(key.length()<8||key.length()>10000)throw new IOException("Bitte einen gültigen Garmin-Key eingeben.");writeVault("garmin-key.enc",key);token=null;return new JSONObject().put("ok",true);}
  if(p.equals("/api/test")){accessToken(true);return new JSONObject().put("ok",true).put("message","Garmin-Verbindung hergestellt.");}
  if(p.equals("/api/garmin")){byte[] b=garmin(body.getString("path"));return b.length==0?JSONObject.NULL:new JSONTokener(new String(b,StandardCharsets.UTF_8)).nextValue();}
  if(p.equals("/api/save")||p.equals("/api/import")){validateArchive(body);body.remove("demo");writeVault("archive.enc",body.toString());return new JSONObject().put("ok",true);}
  if(p.equals("/api/settings")){JSONObject db=archive(),s=db.getJSONObject("settings");for(String k:new String[]{"startDate","detailed","cycle","goalHours","raceDate","raceName","sleepTarget"})if(body.has(k))s.put(k,body.get(k));writeVault("archive.enc",db.toString());return new JSONObject().put("ok",true);}
  if(p.equals("/api/notes")){JSONObject db=archive();JSONArray notes=db.optJSONArray("notes");if(notes==null)notes=new JSONArray();if(body.has("remove")){JSONArray keep=new JSONArray();for(int i=0;i<notes.length();i++)if(!notes.getJSONObject(i).optString("id").equals(body.getString("remove")))keep.put(notes.get(i));notes=keep;}else{body.put("id",UUID.randomUUID().toString());notes.put(body);}db.put("notes",notes);writeVault("archive.enc",db.toString());return new JSONObject().put("ok",true);}
  if(p.equals("/api/reset")){writeVault("archive.enc",fresh().toString());return new JSONObject().put("ok",true);}
  if(p.equals("/api/export-file")){export(body.getString("name"),body.optString("mime","application/json"),body.getString("text").getBytes(StandardCharsets.UTF_8));return new JSONObject().put("ok",true);}
  if(p.equals("/api/original")){String id=body.getString("id");if(!id.matches("[0-9]+"))throw new IOException("Ungültige Aktivität.");export("garmin-"+id+".zip","application/zip",garmin("/download-service/files/activity/"+id));return new JSONObject().put("ok",true);}
  throw new IOException("Unbekannte Aktion.");
 }
 class Bridge {
  @JavascriptInterface public void request(int id,String p,String method,String json){worker.execute(()->{JSONObject result=new JSONObject();try{synchronized(lock){result.put("data",dispatch(p,method,new JSONObject(json)));}}catch(Exception e){try{result.put("error",e.getMessage()==null?"Aktion fehlgeschlagen.":e.getMessage());if(e instanceof ApiError){result.put("status",((ApiError)e).status);result.put("retryAfter",((ApiError)e).retryAfter);}}catch(JSONException ignored){}}String reply="window.StrideReply("+id+","+result.toString()+")";runOnUiThread(()->{if(web!=null)web.evaluateJavascript(reply,null);});});}
 }
 static class ApiError extends IOException {final int status;final String retryAfter;ApiError(int status,String message,String retryAfter){super(message);this.status=status;this.retryAfter=retryAfter;}}
 @Override protected void onDestroy(){if(fileCallback!=null)fileCallback.onReceiveValue(null);web.removeJavascriptInterface("StrideNative");web.destroy();web=null;worker.shutdown();super.onDestroy();}
}
