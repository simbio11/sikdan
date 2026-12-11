# 하루판(Helios) 연결

식단 앱은 하루판 코드를 바꾸지 않습니다. 지금 바로 되는 방법과, 하루판 쪽에서 준비하면 되는 방법을 적어 둡니다.

## 지금 바로 되는 방법

1. 식단표에서 **하루판으로 보내기**를 누릅니다.
2. **복사**를 누르고 하루판 AI 비서에게 붙여 넣습니다. 비서가 식단 계획 도구로 각 끼니를 '계획'으로 넣습니다.

글은 이런 모양입니다.

```
아래 식단을 하루판 식단에 '계획'으로 넣어 줘. 먹은 기록이 아니라 계획이야.
- 2026-12-14(월) 저녁: 김치찌개, 계란말이
```

**파일 받기**는 같은 내용을 `PUT /meals/slot` 본문 목록(JSON)으로 저장합니다. 각 항목은 `{date, meal, text, plan: true}` 입니다.

## 바로 보내기를 쓰려면 (하루판 쪽 변경)

식단 앱은 `https://simbio11.github.io` 에서 열리는 https 페이지라서, 브라우저가 하루판 서버로 바로 보내려면 하루판 쪽에서 아래가 필요합니다.

1. **CORS 허용:** `https://simbio11.github.io` 출처의 `PUT /meals/slot` 요청과 `OPTIONS` 미리 요청에 `Access-Control-Allow-Origin`, `Access-Control-Allow-Methods: PUT, OPTIONS`, `Access-Control-Allow-Headers: authorization, content-type` 을 돌려줍니다.
2. **https 주소:** http 주소로는 브라우저가 막습니다(혼합 콘텐츠). 예를 들어 Tailscale serve 같은 것으로 https 주소를 엽니다.
3. **집 안 주소라면:** 크롬은 공개 사이트에서 사설 네트워크 주소로 가는 요청에 `Access-Control-Allow-Private-Network: true` 응답을 요구할 수 있습니다.
4. 앱 설정의 **하루판 연결**에 서버 주소(예: `https://…`)와 토큰을 넣습니다. 토큰은 이 기기에만 저장되고 백업·드라이브에는 빠집니다.

앱은 끼니마다 `Authorization: Bearer <토큰>` 으로 `PUT {주소}/meals/slot` 을 보내고, 오늘 이전 날짜는 보내지 않습니다(계획은 앞날만).

## 더 편하게 하려면 (선택)

- 하루판이 위 JSON 파일 가져오기를 지원하면 파일로도 넣을 수 있습니다.
- 하루판 PWA가 공유 대상(share target)을 받으면 식단 앱의 **공유** 버튼으로 바로 넘길 수 있습니다.
