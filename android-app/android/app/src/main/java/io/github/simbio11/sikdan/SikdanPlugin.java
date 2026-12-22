package io.github.simbio11.sikdan;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;

/**
 * 웹 화면(js/native.js)이 부르는 식단 전용 기능.
 * - takeShare / "share" 이벤트: 다른 앱의 '공유'로 받은 글·링크 (유튜브 링크 등) → 메모함
 * - shareText: 다른 앱으로 보내기 (카카오톡 등)
 * - copyText: 클립보드에 복사 (앱 화면에서는 웹 복사가 막힐 때가 있다)
 * - saveFile: 파일로 저장 (백업 등. 어디에 둘지 휴대폰 '파일' 화면에서 고른다)
 * - pickFile / readPicked / forgetPicked: 휴대폰 '파일' 화면에서 고른 파일 하나를 기억해 두고 다시 읽는다(읽기만).
 *   구글 드라이브에 있는 헬리오스 사본을 읽을 때 쓴다. 고른 그 파일만 볼 수 있다.
 * - keepAlive: 식단 계획을 AI 가 짜는 동안 앞쪽 서비스(PlanService)로 앱이 멈추지 않게 한다
 * - googleToken: 구글 드라이브 연결. 앱 화면(WebView) 안에서는 구글 로그인 창이 막혀서,
 *   휴대폰에 로그인된 구글 계정으로 드라이브 앱 전용 폴더(drive.appdata) 권한을 받는다.
 *   구글 클라우드에 이 앱(패키지 이름 + 서명 지문)을 '안드로이드' 클라이언트로 등록해야 한다 (docs/ANDROID.md).
 */
@CapacitorPlugin(name = "Sikdan")
public class SikdanPlugin extends Plugin {

    private static final String DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata";

    private JSObject pendingShare;
    private ActivityResultLauncher<IntentSenderRequest> authLauncher;
    private PluginCall authCall;

    @Override
    public void load() {
        pendingShare = shareFrom(getActivity().getIntent());
        authLauncher = getActivity().registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), this::onAuthResult);
    }

    // ---------- 공유 받기 ----------

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        JSObject s = shareFrom(intent);
        if (s != null) notifyListeners("share", s, true);
    }

    // 인텐트에서 공유받은 글을 꺼내고, 앱을 다시 열 때 또 처리되지 않게 지운다
    private JSObject shareFrom(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return null;
        String type = intent.getType();
        if (type == null || !type.startsWith("text/")) return null;
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        String title = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        intent.setAction(null);
        if (text == null && title == null) return null;
        JSObject s = new JSObject();
        s.put("title", title == null ? "" : title);
        s.put("text", text == null ? "" : text.toString());
        return s;
    }

    @PluginMethod
    public void takeShare(PluginCall call) {
        JSObject r = new JSObject();
        if (pendingShare != null) r.put("share", pendingShare);
        pendingShare = null;
        call.resolve(r);
    }

    // ---------- 식단 짜는 동안 멈추지 않게 ----------

    @PluginMethod
    public void keepAlive(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        Context ctx = getContext();
        Intent i = new Intent(ctx, PlanService.class);
        try {
            if (on && PlanService.running) {
                PlanService.update(ctx, call.getString("title", "식단 계획"), call.getString("text", "AI가 식단을 짜는 중이에요"));
            } else if (on) {
                i.putExtra("title", call.getString("title", "식단 계획"));
                i.putExtra("text", call.getString("text", "AI가 식단을 짜는 중이에요"));
                androidx.core.content.ContextCompat.startForegroundService(ctx, i);
            } else {
                ctx.stopService(i);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("진행 알림을 띄우지 못했어요");
        }
    }

    // ---------- 다른 앱으로 보내기 ----------

    @PluginMethod
    public void shareText(PluginCall call) {
        String text = call.getString("text", "");
        String title = call.getString("title", "식단");
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
        try {
            getActivity().startActivity(Intent.createChooser(send, title));
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("보낼 앱이 없어요");
        }
    }

    @PluginMethod
    public void copyText(PluginCall call) {
        String text = call.getString("text", "");
        getActivity().runOnUiThread(() -> {
            try {
                ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
                cm.setPrimaryClip(ClipData.newPlainText("식단", text));
                call.resolve();
            } catch (Exception e) {
                call.reject("복사하지 못했어요");
            }
        });
    }

    // ---------- 파일로 저장 ----------

    @PluginMethod
    public void saveFile(PluginCall call) {
        String name = call.getString("name", "sikdan.json");
        String mime = call.getString("mime", "application/json");
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, name);
        try {
            startActivityForResult(call, i, "saveFileResult");
        } catch (ActivityNotFoundException e) {
            call.reject("파일을 저장할 앱이 없어요");
        }
    }

    @ActivityCallback
    private void saveFileResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        JSObject r = new JSObject();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            r.put("saved", false);
            call.resolve(r);
            return;
        }
        Uri uri = data.getData();
        try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (out == null) throw new Exception("no stream");
            out.write(call.getString("text", "").getBytes(StandardCharsets.UTF_8));
            r.put("saved", true);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("파일을 저장하지 못했어요");
        }
    }

    // ---------- 고른 파일 다시 읽기 ----------

    private static final String PICKED_PREFS = "sikdan_picked";
    private static final int PICKED_MAX = 20 * 1024 * 1024;

    private SharedPreferences pickedPrefs() {
        return getContext().getSharedPreferences(PICKED_PREFS, Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void pickFile(PluginCall call) {
        if (call.getString("key", "").isEmpty()) {
            call.reject("고를 파일 이름표가 없어요");
            return;
        }
        // 드라이브가 .gz 의 종류를 여러 가지로 알려 줘서 종류로 거르지 않는다(내용은 화면 쪽에서 확인)
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try {
            startActivityForResult(call, i, "pickFileResult");
        } catch (ActivityNotFoundException e) {
            call.reject("파일을 고를 앱이 없어요");
        }
    }

    @ActivityCallback
    private void pickFileResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.resolve(new JSObject());
            return;
        }
        Uri uri = data.getData();
        String key = call.getString("key", "");
        try {
            getContext().getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (SecurityException e) {
            // 계속 읽을 권한을 안 주는 앱이면 이번만 읽는다(다음에는 다시 골라야 한다)
        }
        String old = pickedPrefs().getString(key, null);
        if (old != null && !old.equals(uri.toString())) release(Uri.parse(old));
        pickedPrefs().edit().putString(key, uri.toString()).apply();
        readAsync(call, uri);
    }

    @PluginMethod
    public void readPicked(PluginCall call) {
        String saved = pickedPrefs().getString(call.getString("key", ""), null);
        if (saved == null) {
            call.resolve(new JSObject());
            return;
        }
        readAsync(call, Uri.parse(saved));
    }

    @PluginMethod
    public void forgetPicked(PluginCall call) {
        String key = call.getString("key", "");
        String saved = pickedPrefs().getString(key, null);
        if (saved != null) release(Uri.parse(saved));
        pickedPrefs().edit().remove(key).apply();
        call.resolve();
    }

    private void release(Uri uri) {
        try {
            getContext().getContentResolver().releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (SecurityException e) {
            // 이미 없는 권한
        }
    }

    // 드라이브 파일은 여는 동안 내려받으므로 화면이 멈추지 않게 따로 읽는다
    private void readAsync(PluginCall call, Uri uri) {
        new Thread(() -> {
            try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
                if (in == null) throw new java.io.FileNotFoundException();
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    if (out.size() > PICKED_MAX) {
                        call.reject("파일이 너무 커요", "big");
                        return;
                    }
                }
                JSObject r = new JSObject();
                describe(uri, r);
                r.put("data", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
                call.resolve(r);
            } catch (SecurityException e) {
                call.reject("파일을 볼 권한이 없어졌어요. 파일을 다시 골라 주세요.", "gone");
            } catch (java.io.FileNotFoundException e) {
                call.reject("고른 파일을 열지 못했어요. 인터넷 연결을 확인하거나 파일을 다시 골라 주세요.", "missing");
            } catch (Exception e) {
                call.reject("파일을 읽지 못했어요. 인터넷 연결을 확인해 주세요.", "read");
            }
        }).start();
    }

    private void describe(Uri uri, JSObject r) {
        String[] cols = { OpenableColumns.DISPLAY_NAME, DocumentsContract.Document.COLUMN_LAST_MODIFIED };
        try (Cursor c = getContext().getContentResolver().query(uri, cols, null, null, null)) {
            if (c == null || !c.moveToFirst()) return;
            int name = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
            int time = c.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED);
            if (name >= 0) r.put("name", c.getString(name));
            if (time >= 0) r.put("modified", c.getLong(time));
        } catch (Exception e) {
            // 이름·시각은 없어도 된다
        }
    }

    // ---------- 구글 드라이브 연결 ----------

    @PluginMethod
    public void googleToken(PluginCall call) {
        if (authCall != null) {
            call.reject("구글 연결이 이미 진행 중이에요", "busy");
            return;
        }
        boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", false));
        AuthorizationRequest req = AuthorizationRequest.builder().setRequestedScopes(Collections.singletonList(new Scope(DRIVE_SCOPE))).build();
        Identity.getAuthorizationClient(getActivity())
            .authorize(req)
            .addOnSuccessListener(result -> {
                if (result.hasResolution()) {
                    // 처음 한 번은 계정 고르기·허용 화면이 필요하다
                    if (!interactive || result.getPendingIntent() == null) {
                        call.reject("구글 연결을 다시 해야 해요", "auth");
                        return;
                    }
                    authCall = call;
                    try {
                        authLauncher.launch(new IntentSenderRequest.Builder(result.getPendingIntent().getIntentSender()).build());
                    } catch (Exception e) {
                        authCall = null;
                        call.reject("구글 연결 화면을 열지 못했어요", "auth");
                    }
                    return;
                }
                resolveToken(call, result);
            })
            .addOnFailureListener(e -> call.reject(explain(e), "auth"));
    }

    private void onAuthResult(ActivityResult res) {
        PluginCall call = authCall;
        authCall = null;
        if (call == null) return;
        if (res.getResultCode() != Activity.RESULT_OK || res.getData() == null) {
            call.reject("구글 연결을 취소했어요", "auth");
            return;
        }
        try {
            AuthorizationResult result = Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(res.getData());
            resolveToken(call, result);
        } catch (ApiException e) {
            call.reject(explain(e), "auth");
        }
    }

    private void resolveToken(PluginCall call, AuthorizationResult result) {
        String token = result.getAccessToken();
        if (token == null || token.isEmpty()) {
            call.reject("구글 연결을 마치지 못했어요", "auth");
            return;
        }
        JSObject r = new JSObject();
        r.put("token", token);
        call.resolve(r);
    }

    private static String explain(Exception e) {
        if (e instanceof ApiException) {
            int code = ((ApiException) e).getStatusCode();
            // 10 = DEVELOPER_ERROR: 구글 클라우드에 이 앱의 안드로이드 클라이언트(패키지 이름·SHA-1)가 없거나 다르다
            if (code == 10) return "구글 클라우드에 이 앱(안드로이드 클라이언트)을 먼저 등록해야 해요. 안내: docs/ANDROID.md";
            if (code == 7) return "인터넷에 연결되지 않았어요";
            if (code == 16 || code == 12501) return "구글 연결을 취소했어요";
            return "구글 연결을 하지 못했어요 (코드 " + code + ")";
        }
        return "구글 연결을 하지 못했어요";
    }
}
