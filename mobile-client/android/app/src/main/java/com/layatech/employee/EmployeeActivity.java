package com.layatech.employee;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.*;
import android.widget.*;
import java.net.URI;

public final class EmployeeActivity extends Activity {
    private WebView web;
    private String origin;
    private GeolocationPermissions.Callback location;
    private String requesting;
    private int dp(int n) {return Math.round(n * getResources().getDisplayMetrics().density);}

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        String saved=getPreferences(0).getString("origin", "");
        if(saved.isEmpty()) setup(); else open(saved);
    }

    private void setup() {
        if(web!=null){web.stopLoading();web.destroy();web=null;}
        origin=null;
        LinearLayout page=new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(26),dp(82),dp(26),dp(28));
        page.setBackgroundColor(Color.rgb(24,41,83));
        TextView title=new TextView(this);
        title.setText("LAYA Employee");
        title.setTextSize(28); title.setTextColor(Color.WHITE);
        TextView help=new TextView(this);
        help.setText("Enter the secure CRM address provided by your organization. Confirm the domain before signing in.");
        help.setTextSize(16); help.setTextColor(Color.WHITE);help.setPadding(0,dp(16),0,dp(26));
        EditText url=new EditText(this);
        url.setHint("https://crm.example.org");
        url.setSingleLine(true);url.setInputType(17);
        url.setTextColor(Color.BLACK);url.setHintTextColor(Color.DKGRAY);
        url.setBackgroundColor(Color.WHITE);url.setPadding(dp(12),dp(14),dp(12),dp(14));
        Button button=new Button(this);
        button.setText("Connect to CRM");button.setTextColor(Color.WHITE);
        button.setBackgroundColor(Color.rgb(207,52,24));
        button.setOnClickListener(v->{
            try {
                URI u=URI.create(url.getText().toString().trim());
                if(!"https".equalsIgnoreCase(u.getScheme()) || u.getHost()==null || u.getUserInfo()!=null ||
                  !(u.getPath().equals("/")||u.getPath().isEmpty()) || u.getQuery()!=null || u.getFragment()!=null || u.getPort()>65535)throw new IllegalArgumentException();
                String site="https://"+u.getHost().toLowerCase(java.util.Locale.ROOT)+(u.getPort()>0&&u.getPort()!=443?":"+u.getPort():"");
                new AlertDialog.Builder(this).setTitle("Confirm organization server").setMessage(site).setPositiveButton("Connect",(d,w)->open(site)).setNegativeButton("Cancel",null).show();
            } catch(Exception e){url.setError("Use a complete HTTPS address without a path.");}
        });
        page.addView(title);page.addView(help);page.addView(url);
        LinearLayout.LayoutParams params=new LinearLayout.LayoutParams(-1,dp(52));
        params.topMargin=dp(18); page.addView(button,params);
        setContentView(page);
    }
    private boolean same(Uri u) {
        return origin!=null && "https".equals(u.getScheme()) && origin.equals("https://"+u.getEncodedAuthority());
    }
    private void disconnect(){
        if(location!=null)finishLocation(false);
        getPreferences(0).edit().clear().apply();
        CookieManager.getInstance().removeAllCookies(null);
        WebStorage.getInstance().deleteAllData();
        if(web!=null)web.clearCache(true);
        setup();
    }
    @SuppressLint("SetJavaScriptEnabled")
    private void open(String site) {
        origin=site;
        LinearLayout shell=new LinearLayout(this);
        shell.setOrientation(LinearLayout.VERTICAL);
        shell.setFitsSystemWindows(true);
        Button bar=new Button(this);
        bar.setText(site+"    ·    Change server");
        bar.setAllCaps(false);bar.setTextSize(12);
        bar.setBackgroundColor(Color.rgb(24,41,83));bar.setTextColor(Color.WHITE);
        bar.setOnClickListener(v->new AlertDialog.Builder(this).setTitle("Clear this app’s local sign-in?").setPositiveButton("Change server",(d,w)->disconnect()).setNegativeButton("Stay",null).show());
        shell.addView(bar,new LinearLayout.LayoutParams(-1,dp(46)));
        web=new WebView(this);
        shell.addView(web,new LinearLayout.LayoutParams(-1,0,1));
        setContentView(shell);
        WebSettings prefs=web.getSettings();
        prefs.setJavaScriptEnabled(true);prefs.setDomStorageEnabled(true);
        prefs.setAllowFileAccess(false);prefs.setAllowContentAccess(false);
        prefs.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        prefs.setGeolocationEnabled(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){return !same(r.getUrl());}
            public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest r) {
                if (r.isForMainFrame() && !same(r.getUrl())) return new WebResourceResponse("text/plain","utf-8",null);
                return null;
            }
            public void onPageFinished(WebView w,String url){
                if(w==web && same(Uri.parse(url)))getPreferences(0).edit().putString("origin",site).apply();
            }
            public void onReceivedError(WebView w,WebResourceRequest r, WebResourceError e){
                if(w==web && r.isForMainFrame())Toast.makeText(EmployeeActivity.this,"Check your network and the server address.",Toast.LENGTH_LONG).show();
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            public void onGeolocationPermissionsShowPrompt(String site,GeolocationPermissions.Callback cb){
                if(!same(Uri.parse(site)) || location!=null){cb.invoke(site,false,false);return;}
                location=cb;requesting=site;
                if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED)finishLocation(true);
                else requestPermissions(new String[]{Manifest.permission.ACCESS_COARSE_LOCATION,Manifest.permission.ACCESS_FINE_LOCATION},42);
            }
        });
        web.loadUrl(site+"/");
    }
    private void finishLocation(boolean grant){
        if(location!=null)location.invoke(requesting,grant,false);
        location=null;
    }
    @Override public void onRequestPermissionsResult(int code,String[] names,int[] results){
        super.onRequestPermissionsResult(code,names,results);
        if(code==42)finishLocation(checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)==PackageManager.PERMISSION_GRANTED);
    }
    @Override public void onBackPressed(){
        if(web!=null&&web.canGoBack())web.goBack();else super.onBackPressed();
    }
    @Override protected void onDestroy(){finishLocation(false);if(web!=null)web.destroy();super.onDestroy();}
}
