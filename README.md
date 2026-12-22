# 2026 KYSPC 중고등부 겨울 수련회 합심기도

코이노스영생장로교회(KYSPC) 중고등부 겨울 수련회를 위한 **「이날 합심기도로 함께하겠습니다」** 합심기도 신청 웹앱입니다.

- 성도용 페이지: <https://pd15015.github.io/Kyspc-prayer/>
- 백엔드(Apps Script 웹앱): `https://script.google.com/macros/s/AKfycbyP2Av39E0MO3v8EQuhdR3NapHzD0h7hjxkuoOU45fmHAfJDK0tt2i2Nt08JmKm338/exec`
- 구글 시트: <https://docs.google.com/spreadsheets/d/1YfKFjoH5R8ttUgCYEqJvU2Uz-uTZCQwbc2uKZGsbTew/edit> (`KYSPC 중고등부 수련회 합심기도`, `pd@kychurch.com`)
- 관리자 PIN: 시트 `Settings` 탭의 `admin_pin` (배포본 시트에 설정되어 있음)

## 기능

- **합심 기도 신청** — 이름, 날짜(여러 날 동시 선택 가능), 짧은 기도 한마디(선택)를 적고 「이날 합심기도로 함께하겠습니다 🙏」 버튼으로 신청합니다.
- **날짜별 현황판** — `전체 보기`와 날짜(`12/27(주일)` …) 탭으로 나누어, 각 날짜에 신청한 모든 분의 이름과 기도 한마디를 보여 줍니다. 같은 이름·같은 날짜의 중복 신청은 서버에서 막습니다.
- **내 신청 취소** — 이 브라우저에서 신청한 항목(`ClientToken` 일치)에는 작은 `취소` 버튼이 붙습니다.
- **함께 드릴 기도제목** — 전체 공통(`ALL`) 기도제목과 선택한 날짜의 기도제목을 보여 줍니다.
- **관리자 (PIN 입력)** — 모달 안에 3개 탭
  1. **기본 설정** — 타이틀·부제·배지·버튼 문구·기도제목 카드 제목, 날짜 목록(추가·수정·삭제)
  2. **기도제목 관리** — 전체 공통 / 날짜별 기도제목 추가·수정·삭제
  3. **신청자 관리** — 날짜별 신청자 확인·삭제, 취소된 신청 정리

## 다음 수련회·행사로 재사용하기

관리자 화면의 **기본 설정**과 **기도제목 관리**에서 그대로 바꾸면 됩니다. 코드는 고칠 필요 없습니다. 구글 시트에서 직접 고쳐도 됩니다.

| 시트 탭 | 내용 |
| --- | --- |
| `Config` | `key` / `value` — `title`, `subtitle`, `badge`, `buttonText`, `prayerTitle`, `dates` |
| `PrayerTopics` | `ID` / `Date`(`ALL` 또는 `YYYY-MM-DD`) / `Text` / `SortOrder` / `Status` |
| `Signups` | `ID` / `CreatedAt` / `Date` / `Name` / `Note` / `ClientToken` / `Status` |
| `Settings` | `admin_pin` (관리자 PIN) |

`Config.dates` 는 JSON 배열 또는 줄바꿈으로 나눈 `날짜|이름|부제` 형식입니다. 예:

```
2026-12-27|12/27 (주일)|첫째 날
2026-12-28|12/28 (월)|둘째 날
```

날짜를 바꾸거나 빼도 예전 날짜로 들어온 신청은 `Signups` 시트에 그대로 남아 있고, 현황판 `전체 보기` 아래 `이전 날짜 신청`으로 계속 보입니다.

## API (`Code.gs`, GET·POST 모두 지원, `callback=함수명` 이면 JSONP)

| 요청 | 설명 |
| --- | --- |
| `?api=list` | `{ ok, config, dates, prayerTopics, signups, serverTime }` |
| `?api=admin_list&pin=<PIN>` | 관리자 확인용 — `list` 와 같은 내용 + `admin: true` |
| `?api=signup&name=..&dates=2026-12-27,2026-12-28&note=..&token=..` | 신청. 같은 이름+날짜의 active 신청은 건너뜀. POST JSON 가능 |
| `?api=cancel&id=..&token=..` (또는 `&pin=<PIN>`) | 신청 취소(`Status=cancelled`) |
| `?api=saveConfig&pin=<PIN>&title=..&subtitle=..&badge=..&buttonText=..&prayerTitle=..&dates=..` | 기본 설정 저장 |
| `?api=saveTopic&pin=<PIN>&date=ALL\|2026-12-27&text=..&id=..` | 기도제목 추가 / 수정 |
| `?api=deleteTopic&pin=<PIN>&id=..` | 기도제목 삭제(`Status=deleted`) |
| `?api=admin_purge&pin=<PIN>` | 취소된 신청 행 정리 |

## 파일

- `index.html` — 성도용 페이지 (히어로·요약·기도제목·신청·현황판·관리자 모달). 설정과 기도제목은 서버에서 동적으로 불러오고, 마지막 성공 데이터를 `localStorage` 에 캐시해 바로 그립니다.
- `Code.gs` — Apps Script 백엔드(구글 시트). 실제 관리자 PIN 은 시트 `Settings.admin_pin` 에 있으며, 공개 저장소의 기본값은 자리표시자(`ADMIN_PIN_HERE`)입니다.
- `manifest.webmanifest`, `assets/icons/*` — 앱 아이콘·매니페스트, `assets/kyspc-logo.png` — 흰색 교회 로고, `make_icons.py` — 아이콘 생성 스크립트
- `test_local.py` — 로컬 서버로 모바일(390px)·데스크톱(1280px) 화면과 실제 `/exec` 연동(신청·취소·관리자 설정/기도제목)을 검증하는 Playwright 스크립트

## 운영 메모

- 모바일 로딩은 `fetch` GET(20초 타임아웃) → JSONP 폴백 → 1회 자동 재시도 순서입니다.
- Apps Script 를 고친 뒤에는 기존 배포를 **배포 관리 → 수정 → 새 버전**으로 올리면 `/exec` 주소가 그대로 유지됩니다.
- GitHub Pages 는 `cache-control: max-age=600` 이라 바로 반영이 안 되면 `?v=N` 을 붙여 확인합니다.
