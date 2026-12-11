package io.github.simbio11.sikdan;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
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
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;

/**
 * 웹 화면(js/native.js)이 부르는 식단 전용 기능.
 * - takeShare / "share" 이벤트: 다른 앱의 '공유'로 받은 글·링크 (유튜브 링크 등) → 메모함
 * - shareText: 다른 앱으로 보내기 (카카오톡 등)
 * - copyText: 클립보드에 복사 (앱 화면에서는 웹 복사가 막힐 때가 있다)
 * - saveFile: 파일로 저장 (백업 등. 어디에 둘지 휴대폰 '파일' 화면에서 고른다)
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
