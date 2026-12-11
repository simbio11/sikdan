package io.github.simbio11.sikdan;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 식단 전용 기능(공유 받기·파일 저장·보내기·구글 드라이브 연결)은 웹 화면이 뜨기 전에 등록한다
        registerPlugin(SikdanPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
