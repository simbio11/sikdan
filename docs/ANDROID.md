# 안드로이드 앱 (APK)

웹앱을 그대로 감싼 안드로이드 앱이에요(Capacitor 8). 화면과 기능은 웹앱과 같고, 앱에서만 되는 것이 몇 가지 더 있어요.

- 최신 APK: https://github.com/simbio11/sikdan/releases/latest/download/sikdan.apk
- 릴리스 목록: https://github.com/simbio11/sikdan/releases

## 설치

1. 폰에서 위 최신 APK 주소를 열어 `sikdan.apk`를 받아요.
2. 처음이면 "출처를 알 수 없는 앱 설치"를 허용해요(받은 브라우저 앱에 허용).
3. 새 버전이 나오면 같은 주소로 받아 덮어 설치하면 돼요. 기록은 그대로예요.

웹앱(https://simbio11.github.io/sikdan/)과 앱은 **기록을 따로** 저장해요. 웹앱에서 쓰던 기록을 옮기려면 웹앱 설정 → **백업 파일 받기** → 앱 설정 → **백업 불러오기**로 넣거나, 드라이브 동기화를 켜세요. AI 키는 백업에 안 들어가니 앱 설정에 다시 넣어요.

## 앱에서만 되는 것

- **유튜브 등에서 공유 → 식단:** 공유 메뉴의 "식단 메모함에 넣기"를 누르면 링크와 제목이 메모함 입력 칸에 들어가요.
- **정한 시각에 알림:** 설정 → 알림을 켜고 알림 시각을 정하면 정기점검 날, 기한이 다가온 재료·남은 음식을 그 시각에 알려요(앞으로 7일 치를 미리 걸고, 기록이 바뀌면 다시 계산해요). 처음 켤 때 알림 허용을 물어요. 배터리 절약 모드에서는 몇 분 늦을 수 있어요.
- **요리 타이머 알림:** 요리 모드 타이머가 끝나면 앱이 뒤에 있어도 휴대폰 알림이 와요.
- **파일로 저장:** 백업·하루판 파일을 휴대폰 '파일' 화면에서 고른 곳에 저장해요.
- **보내기:** 하루판 글을 카카오톡 등 다른 앱으로 보내요.
- **사진으로 재고 넣기:** 웹앱과 같이 카메라가 바로 열려요.

## 구글 드라이브 동기화

앱 화면 안에서는 구글 로그인 창이 막혀 있어서(구글 정책), 앱은 **휴대폰에 로그인된 구글 계정**으로 드라이브 권한을 받아요. 그래서 구글 클라우드에 이 앱을 한 번 등록해야 해요. 웹앱용으로 만든 프로젝트([DRIVE-SYNC.md](DRIVE-SYNC.md))에 클라이언트를 하나 더 만들면 돼요.

1. https://console.cloud.google.com/ → 웹앱 때 만든 `sikdan` 프로젝트.
2. **API 및 서비스 → 사용자 인증 정보 → 사용자 인증 정보 만들기 → OAuth 클라이언트 ID**.
3. 애플리케이션 유형: **Android**.
4. 패키지 이름: `io.github.simbio11.sikdan`
5. SHA-1 인증서 디지털 지문: GitHub의 **Actions → 안드로이드 앱 → 최근 성공한 실행**의 요약(Summary) 화면 "서명 지문"에 나오는 `SHA1:` 값을 붙여 넣어요.
6. 만들기. 앱에 넣을 값은 없어요(구글이 패키지 이름과 지문으로 앱을 알아봐요).
7. 앱 설정 → 기기 간 동기화 → **드라이브와 맞추기** → 계정 고르기·허용.

"구글 클라우드에 이 앱을 먼저 등록해야 해요"가 나오면 패키지 이름이나 SHA-1이 다르거나, 동의 화면의 테스트 사용자에 그 구글 계정이 없는 거예요. 등록하고 몇 분 뒤에 다시 해 보세요. 한 번 허용하면 그다음부터는 앱을 열 때 조용히 다시 연결돼요.

## 빌드 (GitHub Actions)

`main`에 웹앱이나 `android-app/`이 바뀌어 올라가면 `.github/workflows/android.yml`이 시험 → APK 빌드 → 릴리스(태그 `apk-v버전`)까지 해요. 버전은 `웹앱 버전.빌드 번호`(예: 0.5.0.3)예요.

### 서명 비밀번호 (처음 한 번)

휴대폰에 덮어 설치하려면 늘 같은 키로 서명해야 해요. 키는 저장소에 암호화해서 두고, 푸는 비밀번호는 GitHub 시크릿에 둬요.

1. 저장소 **Settings → Secrets and variables → Actions → New repository secret**.
2. 이름 `SIKDAN_SIGNING_PASSWORD`, 값은 직접 정한 긴 비밀번호. 따로 적어 두세요.
3. **Actions → 안드로이드 앱 → Run workflow**.

처음 실행 때 새 키를 만들어 `android-app/signing/sikdan-release.p12.enc`로 저장소에 올리고, 다음부터는 그 키로 서명해요. 시크릿이 없으면 서명 안 된 APK만 만들어져서(설치 안 됨) 릴리스에 올라가지 않아요. 비밀번호를 잃어버리면 키를 새로 만들어야 하고, 그때는 앱을 지우고 다시 깔아야 해요(백업 먼저).

## 폴더

- `android-app/package.json`: Capacitor 패키지(안드로이드, 로컬 알림)
- `android-app/capacitor.config.json`: 앱 ID `io.github.simbio11.sikdan`, 이름 `식단`
- `android-app/scripts/copy-web.mjs`: 웹앱 파일을 `android-app/www`로 옮김(빌드할 때마다)
- `android-app/android/`: 안드로이드 프로젝트. 직접 만든 코드는 `app/src/main/java/io/github/simbio11/sikdan/` (공유 받기·보내기·복사·파일 저장·구글 드라이브 연결)
- `android-app/tools/make_icons.py`: `icons/`의 웹 아이콘으로 앱 아이콘·알림 아이콘 만들기
- `js/native.js`: 웹 쪽 연결(웹에서는 아무것도 안 함)

직접 빌드할 때: `cd android-app && npm ci && node scripts/copy-web.mjs && npx cap sync android && cd android && ./gradlew assembleRelease`
